import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../cloud/worker.mjs';

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  sql.exec(readFileSync(new URL('../cloud/0000_capsules.sql', import.meta.url), 'utf8'));
  const env = { DB: {
    prepare(query) {
      const stmt = sql.prepare(query);
      return {
        bind(...args) {
          return {
            run() { return { success: true, meta: { changes: stmt.run(...args).changes } }; },
            all() { return { results: stmt.all(...args) }; }
          };
        }
      };
    },
    batch(stmts) {
      sql.exec('BEGIN IMMEDIATE');
      try {
        const results = stmts.map(s => s.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) { sql.exec('ROLLBACK'); throw error; }
    }
  }};
  const origin = 'https://mark.example.org';
  const peer = randomBytes(8).toString('hex');
  function request(method, route, body, headers) {
    return worker.fetch(new Request(origin + route, {
      method, headers: { origin, 'content-type':'application/json', 'CF-Connecting-IP':peer, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env);
  }
  const post = (payload, headers) => request('POST', '/api/capsules', payload, headers);
  return { env, request, post, sql };
}

const b64 = n => randomBytes(n).toString('base64');
const record = n => ({ iv: b64(12), salt: b64(16), cipher: b64(n) });

test('D1 adapter: 3 MiB split, secure read and authorized cascading deletion', async t => {
  const { request, post, sql } = fixture(t);
  const payload = record(3 * 1024 * 1024);
  const token = randomBytes(32).toString('hex');
  const deleteHash = createHash('sha256').update(token).digest('hex');
  const saved = await post({ ...payload, deleteHash });
  assert.equal(saved.status, 201);
  const { id } = await saved.json();
  assert.match(id, /^[a-f0-9]{32}$/);
  const route = '/api/capsules/' + id;
  const meta = sql.prepare('SELECT count(*) n,max(length(payload)) len FROM capsule_chunks').get();
  assert.equal(meta.n, 6);
  assert.equal(meta.len, 800000);
  const got = await request('GET', route);
  assert.equal(got.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await got.json(), payload);
  assert.equal(await (await request('HEAD', route)).text(), '');
  assert.equal((await request('DELETE', route, { token }, { origin: 'https://other.example.org' })).status, 403);
  assert.equal((await request('DELETE', route, { token: deleteHash })).status, 404);
  assert.equal((await request('DELETE', route, { token })).status, 204);
  assert.equal((await request('GET', route)).status, 404);
  assert.equal(sql.prepare('SELECT count(*) n FROM capsule_chunks').get().n, 0);
});

test('D1 adapter: quota and transactional rollback', async t => {
  const { post, env, sql } = fixture(t);
  env.MAX_CAPSULES = '1';
  env.MAX_CIPHER_BYTES = '128';
  assert.equal((await post(record(129))).status, 507);
  assert.equal((await post(record(128))).status, 201);
  assert.equal((await post(record(16))).status, 507);
  assert.equal(sql.prepare('SELECT count(*) n FROM capsule_chunks').get().n, 1);
  env.MAX_CAPSULES = '5';
  env.MAX_CIPHER_BYTES = '4000000';
  sql.exec("CREATE TRIGGER fault BEFORE INSERT ON capsule_chunks WHEN NEW.part=1 BEGIN SELECT RAISE(ABORT,'test'); END;");
  assert.equal((await post(record(700000))).status, 500);
  assert.equal(sql.prepare('SELECT count(*) n FROM capsules').get().n, 1);
  assert.equal(sql.prepare('SELECT count(*) n FROM capsule_chunks').get().n, 1);
});

test('Worker rejects unknown keys, cross-site writes, malformed packets, and excess traffic', async t => {
  const { request, post } = fixture(t);
  globalThis.serveAssets = req => new Response(new URL(req.url).pathname);
  t.after(() => { delete globalThis.serveAssets; });
  assert.equal(await (await request('GET', '/c/demo')).text(), '/c/demo');
  assert.equal((await request('GET', '/api/capsules')).status, 404);
  assert.equal((await post(record(16), { origin:'https://invalid.example' })).status, 403);
  assert.equal((await post(record(16), { 'sec-fetch-site':'cross-site' })).status, 403);
  assert.equal((await post(record(16), { 'content-type':'text/plain' })).status, 415);
  assert.equal((await post({ ...record(16), letter:'plaintext' })).status, 400);
  assert.equal((await post({ ...record(16), deleteHash: 'bad' })).status, 400);
  assert.equal((await post(record(15))).status, 400);
  assert.equal((await post({ ...record(16), cipher:'!bad' })).status, 400);
  assert.equal((await post(record(3 * 1024 * 1024 + 4096))).status, 413);
  let status;
  for (let i = 0; i < 64 && status !== 429; i++) status = (await post({})).status;
  assert.equal(status, 429);
});