'use strict';

// Node 24+. AI requests are opt-in and never share the capsule storage path.
const {aiStatus,runAI}=require('./agent.mjs');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { openVault, validate, dataPath, maxBody } = require('./db.cjs');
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

function createServer({
  publicDir = path.join(__dirname, '..','frontend'),
  dataDir = dataPath(),
  quota,
  agentEnv=process.env,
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
    return ['POST', 'DELETE'].includes(req.method) ? ++counter.writes <= 30 : ++counter.reads <= 240;
  }

  const config=localOnly&&!agentEnv.MARK_AI_URL&&agentEnv.MARK_AI_LOCAL==='1'
    ? {MARK_AI_URL:'http://127.0.0.1:11434/api/chat',MARK_AI_MODEL:'deepseek-r1:7b'} : agentEnv;
  let day=-1, calls=0;
  function reserve(){
    const today=Math.floor(Date.now()/86400000);
    if(today!==day){day=today;calls=0}
    return ++calls<=(Number(config.MARK_AI_LIMIT)||60);
  }
  const vault = openVault(dataDir, quota);
  const server = http.createServer({ requestTimeout: 30000 }, async (req, res) => {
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
        const match = /^\/api\/capsules\/([a-f0-9]{32})$/.exec(route);
        const agent=route==='/api/agent';
        if(agent && read)return json(200,aiStatus(config));
        const deleting = match && req.method === 'DELETE';
        if (deleting || ((agent || route === '/api/capsules') && req.method === 'POST')) {
          if (!sameOrigin(req, publicOrigin, localOnly)) return fail(403);
          if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415);
          const limit = agent ? 2048 : deleting ? 256 : maxBody;
          if (Number(req.headers['content-length']) > limit) return fail(413);
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > limit) return fail(413);
            chunks.push(chunk);
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (agent) {
            const client=peers.get(req.socket.remoteAddress);
            if(!client || (client.ai=(client.ai||0)+1)>9)return fail(429);
            return json(...await runAI(body,config,reserve));
          }
          if (deleting) {
            if (!body || Object.keys(body).length !== 1 || typeof body.token !== 'string' ||
                !/^[a-f0-9]{64}$/.test(body.token)) return fail(400);
            if (!vault.remove(match[1], body.token)) return fail(404);
            res.writeHead(204);
            return res.end();
          }
          if (!validate(body)) return fail(400);
          const id = vault.insert(body);
          if (!id) return fail(507);
          return json(201, { id });
        }
        if (!read || !match) return fail(404);
        const record = vault.read(match[1]);
        if (!record) return fail(404);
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
  server.once('close', () => vault.close());
  return server;
}

module.exports = { createServer };
if (require.main === module) {
  const configFile=path.join(__dirname,'..','.env.local');
  if(require('node:fs').existsSync(configFile)) process.loadEnvFile(configFile);
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.listen(Number(process.env.PORT || 3333), host, () => {
    console.log('Mark印 http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + server.address().port + '/');
  });
}
