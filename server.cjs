'use strict';

// Node 18+. Only the browser handles plaintext and the passphrase.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const maxCipher = 3 * 1024 * 1024;
const maxBody = Math.ceil(maxCipher / 3) * 4 + 1024;
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.avif': 'image/avif'
}));

function inside(root, target) {
  const rel = path.relative(root, target);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function sameOrigin(req, publicOrigin, localOnly) {
  const { origin, host } = req.headers;
  if (!origin || !host) return false;
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return false;
  if (publicOrigin) return origin === publicOrigin && host.toLowerCase() === new URL(publicOrigin).host;
  if (localOnly && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) return false;
  return origin === 'http://' + host.toLowerCase();
}

function validate(obj) {
  if (!obj || Object.keys(obj).sort().join('|') !== 'cipher|iv|salt') return false;
  for (const key of ['iv', 'salt', 'cipher']) {
    const value = obj[key];
    if (typeof value !== 'string') return false;
    const bytes = Buffer.from(value, 'base64');
    if (bytes.toString('base64') !== value) return false;
    if (key === 'cipher' ? bytes.length < 16 || bytes.length > maxCipher
        : bytes.length !== (key === 'iv' ? 12 : 16)) return false;
  }
  return true;
}

function createServer({
  publicDir = path.join(__dirname, 'public'),
  dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')),
  publicOrigin = process.env.PUBLIC_ORIGIN || '',
  host = process.env.HOST || '127.0.0.1'
} = {}) {
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (!['https:', 'http:'].includes(url.protocol)) throw Error('Invalid PUBLIC_ORIGIN');
    publicOrigin = url.origin;
  }
  const localOnly = ['127.0.0.1', 'localhost', '::1'].includes(host);
  if (inside(publicDir, dataDir) || inside(dataDir, publicDir)) {
    throw Error('DATA_DIR must be separate from public');
  }
  // Per-peer, per-minute API quotas. Ignore untrusted forwarding headers.
  const peers = new Map();
  let minute;
  function allowed(req) {
    const now = Math.floor(Date.now() / 60000);
    if (minute !== now) { peers.clear(); minute = now; }
    const ip = req.socket.remoteAddress;
    if (!peers.has(ip)) {
      if (peers.size >= 10000) return false;
      peers.set(ip, { reads: 0, writes: 0 });
    }
    const counter = peers.get(ip);
    return req.method === 'POST' ? ++counter.writes <= 30 : ++counter.reads <= 240;
  }

  return http.createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const json = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    const fail = status => {
      req.resume();
      json(status, { error: http.STATUS_CODES[status] });
    };
    try {
      const route = decodeURIComponent(req.url.split('?')[0]);
      const read = req.method === 'GET' || req.method === 'HEAD';
      if (route.startsWith('/api/')) {
        if (!allowed(req)) return fail(429);
        if (route === '/api/capsules' && req.method === 'POST') {
          if (!sameOrigin(req, publicOrigin, localOnly)) return fail(403);
          if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415);
          if (Number(req.headers['content-length']) > maxBody) return fail(413);
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > maxBody) return fail(413);
            chunks.push(chunk);
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!validate(body)) return fail(400);
          const id = randomBytes(16).toString('hex');
          await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
          await fs.writeFile(path.join(dataDir, id + '.json'), JSON.stringify(body), { flag: 'wx', mode: 0o600 });
          return json(201, { id });
        }
        const match = /^\/api\/capsules\/([a-f0-9]{32})$/.exec(route);
        if (!read || !match) return fail(404);
        const file = path.join(dataDir, match[1] + '.json');
        if (!(await fs.lstat(file)).isFile()) return fail(404);
        const record = JSON.parse(await fs.readFile(file, 'utf8'));
        if (!validate(record)) return fail(404);
        return json(200, record);
      }
      if (!read) return fail(405);
      const filename = route === '/' || /^\/c\/[a-f0-9]{32}$/.test(route)
        ? 'index.html' : route.slice(1);
      const type = types.get(path.extname(filename).toLowerCase());
      if (!route.startsWith('/') || !type || filename.split('/').some(part =>
        !/^[\p{L}\p{N}_-][\p{L}\p{N} ._-]*$/u.test(part) || /[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))) return fail(404);
      const root = await fs.realpath(publicDir);
      const file = await fs.realpath(path.join(root, filename));
      if (!inside(root, file) || !(await fs.stat(file)).isFile()) return fail(404);
      const bytes = await fs.readFile(file);
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length });
      res.end(bytes);
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      if (error instanceof URIError || error instanceof SyntaxError) return fail(400);
      if (['ENOENT', 'ENOTDIR', 'EISDIR', 'EACCES'].includes(error.code)) return fail(404);
      fail(500);
    }
  });
}

module.exports = { createServer };
if (require.main === module) {
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.listen(Number(process.env.PORT || 3333), host, () => {
    console.log('Mark印 http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + server.address().port + '/');
  });
}
