import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'

// Load the browser module in Node 18+ without requiring a package.json.
globalThis.crypto ??= webcrypto
const code = await readFile(new URL('../frontend/seal.js', import.meta.url))
const { save, open, ndef, writeTag, validTarget } = await import('data:text/javascript;base64,' + code.toString('base64'))
const id = '0123456789abcdef'.repeat(2)
const url = 'https://example.org/c/' + id

test('NDEF URL record, prefix compression and 255-byte boundary', () => {
  const short = ndef(url)
  assert.deepEqual([...short.slice(0, 5)], [0xd1, 1, short.length - 4, 0x55, 4])
  assert.equal('https://' + new TextDecoder().decode(short.slice(5)), url)
  assert.equal(ndef('http://localhost:3333/')[4], 3)
  assert.equal(ndef('https://x/' + 'a'.repeat(252))[2], 255)
  const long = ndef('https://x/' + 'a'.repeat(253))
  assert.deepEqual([...long.slice(0, 8)], [0xc1, 1, 0, 0, 1, 0, 0x55, 4])
  assert.equal(long.length, 263)
  assert.throws(() => ndef('file:///test'))
})

test('NFC refuses local URLs and writes one URL to a blank tag via the Web NFC adapter', async () => {
  assert.equal(validTarget(url), true)
  for (const bad of ['bad', 'http://example.org/', 'https://127.1', 'https://[::1]',
    'https://[::ffff:127.0.0.1]', 'https://app.localhost.', 'https://localhost:3333']) {
    assert.equal(validTarget(bad), false)
    await assert.rejects(writeTag(bad), /HTTPS/)
  }
  await assert.rejects(writeTag(url), /不支持/)
  const controller = new AbortController()
  let writes = 0
  globalThis.NDEFReader = class {
    async write(message, options) {
      assert.deepEqual(message.records, [{ recordType: 'url', data: url }])
      assert.equal(options.overwrite, false)
      options.signal.throwIfAborted()
      writes++
    }
  }
  try {
    await writeTag(url, controller.signal)
    controller.abort()
    await assert.rejects(writeTag(url, controller.signal), /取消/)
    assert.equal(writes, 1)
  } finally { delete globalThis.NDEFReader }
})

test('browser vault encrypts before POST, randomizes records and authenticates on read', async () => {
  const pass = '虚构的测试口令🌊'
  const payload = { text: '十年后，愿你依然喜欢海。', image: 'a'.repeat(220000) }
  const records = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (path, opts) => {
    if (opts.method === 'POST') {
      assert.equal(path, '/api/capsules')
      assert.equal(opts.headers['Content-Type'], 'application/json')
      assert.equal(opts.body.includes(pass) || opts.body.includes(payload.text), false)
      const record = JSON.parse(opts.body)
      assert.deepEqual(Object.keys(record).sort(), ['cipher', 'deleteHash', 'iv', 'salt'])
      assert.equal(Buffer.from(record.iv, 'base64').length, 12)
      assert.equal(Buffer.from(record.salt, 'base64').length, 16)
      records.push(record)
      return new Response(JSON.stringify({ id }), { status: 201 })
    }
    assert.equal(path, '/api/capsules/' + id)
    return new Response(JSON.stringify(records[0]))
  }
  try {
    await assert.rejects(save(payload, ''), /口令/)
    assert.equal(records.length, 0)
    assert.equal(await save(payload, pass), id)
    assert.deepEqual(await open(id, pass), payload)
    await assert.rejects(open(id, '错误口令'), /口令/)
    await save(payload, pass)
    for (const field of ['iv', 'salt', 'cipher']) assert.notEqual(records[0][field], records[1][field])
    records[0].cipher = records[1].cipher
    await assert.rejects(open(id, pass), /损坏/)
    globalThis.fetch = async () => new Response('', { status: 404 })
    await assert.rejects(open(id, pass), /找不到/)
  } finally { globalThis.fetch = originalFetch }
})
