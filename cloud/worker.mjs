import {aiStatus,runAI,countCloud} from '../backend/agent.mjs';
const CHUNK = 800000; // base64 characters, aligned on 4-byte boundaries
const MAX = 3 * 1024 * 1024;
const tokenFormat = /^[a-f0-9]{64}$/;
const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow'
};
const errors = {
  400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 413: 'Payload Too Large',
  415: 'Unsupported Media Type', 429: 'Too Many Requests',
  500: 'Internal Server Error', 507: 'Insufficient Storage'
};
const answer = (status, value) => new Response(status === 204 ? null :
  JSON.stringify(value ?? { error: errors[status] }), { status, headers });
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');

// Best-effort per-isolate throttling. Database quotas apply across all workers.
const clients = new Map();
let minute;
function allowed(request) {
  const now = Math.floor(Date.now() / 60000);
  if (minute !== now) { clients.clear(); minute = now; }
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!clients.has(ip)) {
    if (clients.size >= 10000) return false;
    clients.set(ip, { reads: 0, writes: 0 });
  }
  const counter = clients.get(ip);
  return ['POST', 'DELETE'].includes(request.method) ? ++counter.writes <= 30 : ++counter.reads <= 240;
}

function base64Size(value) {
  if (typeof value !== 'string' || value.length % 4 || /[^a-zA-Z0-9+/=]/.test(value)) return -1;
  try {
    const decoded = atob(value);
    return btoa(decoded) === value ? decoded.length : -1;
  } catch { return -1; }
}

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 0;
  const keys = Object.keys(body);
  if (keys.some(k => !['iv', 'salt', 'cipher', 'deleteHash'].includes(k))) return 0;
  if ('deleteHash' in body && (typeof body.deleteHash !== 'string' || !tokenFormat.test(body.deleteHash))) return 0;
  if (base64Size(body.iv) !== 12 || base64Size(body.salt) !== 16) return 0;
  const bytes = base64Size(body.cipher);
  return bytes >= 16 && bytes <= MAX ? bytes : 0;
}

async function write(env, body) {
  const bytes = validate(body);
  if (!bytes) return answer(400);
  const id = hex(crypto.getRandomValues(new Uint8Array(16)));
  const maxRecords = Number(env.MAX_CAPSULES || 10000);
  const maxBytes = Number(env.MAX_CIPHER_BYTES || 512 * 1024 * 1024);
  if (![maxRecords, maxBytes].every(n => Number.isSafeInteger(n) && n > 0)) return answer(500);
  // One batch checks capacity and writes all parts atomically. When the initial
  // INSERT selects no row, the dependent INSERTs also select no row.
  const batch = [env.DB.prepare(`
    INSERT INTO capsules(id, iv, salt, cipher_bytes, created_ms, delete_hash)
    SELECT ?,?,?,?,?,? FROM (SELECT COUNT(*) AS n, coalesce(SUM(cipher_bytes),0) AS used FROM capsules)
    WHERE n < ? AND used <= ?
  `).bind(id, body.iv, body.salt, bytes, Date.now(), body.deleteHash ?? null, maxRecords, maxBytes - bytes)];
  const chunk = env.DB.prepare('INSERT INTO capsule_chunks(capsule_id,part,payload) SELECT id,?,? FROM capsules WHERE id=?');
  for (let off = 0; off < body.cipher.length; off += CHUNK) {
    batch.push(chunk.bind(off / CHUNK, body.cipher.slice(off, off + CHUNK), id));
  }
  const results = await env.DB.batch(batch);
  if (!results[0].meta.changes) return answer(507);
  if (results.some(r => r.meta.changes !== 1)) return answer(500);
  return answer(201, { id });
}

async function read(db, id) {
  const { results } = await db.prepare(`
    SELECT iv,salt,cipher_bytes,part,payload FROM capsules
    JOIN capsule_chunks ON id=capsule_id WHERE id=? ORDER BY part
  `).bind(id).all();
  if (!results.length) return answer(404);
  const { iv, salt, cipher_bytes } = results[0];
  const cipher = results.map(row => row.payload).join('');
  if (results.some((r, i) => r.part !== i) || base64Size(cipher) !== cipher_bytes) return answer(500);
  return answer(200, { iv, salt, cipher });
}

async function remove(db, id, body) {
  if (!body || Object.keys(body).length !== 1 || typeof body.token !== 'string' ||
      !tokenFormat.test(body.token)) return answer(400);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.token));
  const result = await db.prepare('DELETE FROM capsules WHERE id=? AND delete_hash=?')
    .bind(id, hex(new Uint8Array(digest))).run();
  return answer(result.meta.changes ? 204 : 404);
}

async function api(request, env, url) {
  if (!allowed(request)) return answer(429);
  const match = /^\/api\/capsules\/([a-f0-9]{32})$/.exec(url.pathname);
  if (match && (request.method === 'GET' || request.method === 'HEAD')) return read(env.DB, match[1]);
  const agent=url.pathname==='/api/agent';
  if(agent && request.method==='GET')return answer(200,aiStatus(env));
  const deleting = match && request.method === 'DELETE';
  if (!deleting && !(request.method === 'POST' && (agent || url.pathname === '/api/capsules'))) return answer(404);
  const site = request.headers.get('sec-fetch-site');
  if (request.headers.get('origin') !== url.origin || (site && site !== 'same-origin')) return answer(403);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return answer(415);
  const limit = agent ? 2048 : deleting ? 256 : 4 * MAX / 3 + 1024;
  if (Number(request.headers.get('content-length')) > limit) return answer(413);
  if (!request.body) return answer(400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); return answer(413); }
    text += decoder.decode(value, { stream: true });
  }
  let body;
  try { body = JSON.parse(text + decoder.decode()); } catch { return answer(400); }
  if(agent){
    const bucket=clients.get(request.headers.get('CF-Connecting-IP')||'local');
    if(!bucket || (bucket.ai=(bucket.ai||0)+1)>9)return answer(429);
    return answer(...await runAI(body,env,()=>countCloud(env)));
  }
  return deleting ? remove(env.DB, match[1], body) : write(env, body);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return serveAssets(request);
    try {
      const res = await api(request, env, url);
      return request.method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
    } catch { return answer(500); }
  }
};