'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes, createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { execFileSync } = require('node:child_process');
const { dbPath, openVault } = require('../backend/db.cjs');
const { createServer } = require('../backend/server.cjs');

test('private capsule API and static routes', async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mark33-'));
  const publicDir = path.join(tmp, 'public');
  const dataDir = path.join(tmp, 'private');
  const server = createServer({ dataDir, publicDir, publicOrigin: '', host: '127.0.0.1' });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (path.dirname(tmp) === path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('mark33-')) {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
  await fs.mkdir(publicDir);
  await fs.writeFile(path.join(publicDir, 'index.html'), 'demo');
  await fs.writeFile(path.join(publicDir, '.secret.json'), '{}');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = route => fetch(origin + route);
  const base64 = n => randomBytes(n).toString('base64');
  const body = { salt: base64(16), iv: base64(12), cipher: base64(512) };
  const post = (record, headers = {}) => fetch(origin + '/api/capsules', {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(record)
  });
  assert.equal((await post(body, { origin: 'https://invalid.example' })).status, 403);
  assert.equal((await post(body, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post({ ...body, letter: 'plaintext' })).status, 400);
  assert.equal((await post({ ...body, salt: base64(8) })).status, 400);
  assert.equal((await post({ ...body, iv: 'invalid data' })).status, 400);
  assert.equal((await post({ ...body, cipher: base64(3 * 1024 * 1024 + 4096) })).status, 413);
  assert.equal((await post({ ...body, deleteHash: 'x' })).status, 400);
  const db = new DatabaseSync(dbPath(dataDir), { readOnly: true });
  assert.equal(db.prepare('SELECT count(*) AS n FROM capsules').get().n, 0);
  const saved = await post(body);
  assert.equal(saved.status, 201);
  const { id } = await saved.json();
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.equal(db.prepare('SELECT length(cipher) AS n FROM capsules WHERE id=?').get(id).n, 512);
  db.close();
  const response = await get('/api/capsules/' + id);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), body);
  const token = randomBytes(32).toString('hex');
  const deleteHash = createHash('sha256').update(token).digest('hex');
  const second = await (await post({ ...body, deleteHash })).json();
  assert.deepEqual(await (await get('/api/capsules/' + second.id)).json(), body);
  const remove = (key, value, source = origin) => fetch(origin + '/api/capsules/' + key, {
    method: 'DELETE', headers: { origin: source, 'content-type': 'application/json' },
    body: JSON.stringify({ token: value })
  });
  assert.equal((await remove(second.id, token, 'https://invalid.example')).status, 403);
  assert.equal((await remove(second.id, 'abc')).status, 400);
  assert.equal((await remove(second.id, deleteHash)).status, 404);
  assert.equal((await remove(id, token)).status, 404);
  assert.equal((await get('/api/capsules/' + second.id)).status, 200);
  assert.equal((await remove(second.id, token)).status, 204);
  assert.equal((await remove(second.id, token)).status, 404);
  assert.equal((await get('/api/capsules/' + second.id)).status, 404);
  for (const route of ['/', '/c/' + id]) assert.equal(await (await get(route)).text(), 'demo');
  for (const route of ['/api/capsules', '/api/capsules/' + 'a'.repeat(32), '/.secret.json',
    '/c/123', '/private/' + id + '.json', '/..%2fprivate/' + id + '.json',
    '/..%5cprivate/' + id + '.json', '/server.cjs']) {
    assert.equal((await get(route)).status, 404, route);
  }
  let limit;
  for (let i = 0; i < 65 && limit !== 429; i++) limit = (await post({})).status;
  assert.equal(limit, 429);
});

test('one-time migration, quotas, persistence, online snapshot and verified restore', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mark33-migration-'));
  t.after(async () => {
    if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('mark33-migration-')) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  const key = randomBytes(16).toString('hex');
  const b64 = n => randomBytes(n).toString('base64');
  const record = { iv: b64(12), salt: b64(16), cipher: b64(48) };
  await fs.writeFile(path.join(dir, key + '.json'), JSON.stringify(record));
  const vault = openVault(dir, { maxRecords: 2, maxBytes: 96 });
  const admin = (...args) => execFileSync(process.execPath, [path.join(__dirname, '../scripts/db.cjs'), ...args],
    { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  let saved;
  try {
    assert.deepEqual(vault.read(key), record);
    assert.equal(vault.insert({ ...record, cipher: b64(49) }), null);
    saved = vault.insert(record);
    assert.ok(saved);
    assert.equal(vault.insert(record), null);
    const stats = JSON.parse(admin('stats'));
    assert.equal(stats.records, 2);
    assert.equal(stats.cipherBytes, 96);
    assert.match(admin('check'), /OK/);
    assert.match(admin('backup'), /Verified snapshot/);
  } finally { vault.close(); }
  const snapshots = path.join(dir, 'backups');
  const backup = path.join(snapshots, (await fs.readdir(snapshots)).find(name => name.endsWith('.sqlite')));
  assert.match(admin('check', backup), /OK/);
  const restored = path.join(dir, 'restore');
  await fs.mkdir(restored);
  await fs.copyFile(backup, dbPath(restored));
  for (const location of [dir, restored]) {
    const reopened = openVault(location);
    try {
      assert.deepEqual(reopened.read(saved), record);
      assert.deepEqual(reopened.read(key), record);
    } finally { reopened.close(); }
  }
});
