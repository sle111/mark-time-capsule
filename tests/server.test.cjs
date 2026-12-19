'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { createServer } = require('../server.cjs');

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
  assert.equal((await fs.readdir(tmp)).length, 1);
  const saved = await post(body);
  assert.equal(saved.status, 201);
  const { id } = await saved.json();
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dataDir, id + '.json'), 'utf8')), body);
  const response = await get('/api/capsules/' + id);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), body);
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
