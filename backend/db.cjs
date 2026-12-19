'use strict';

const { DatabaseSync } = require('node:sqlite');
const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const maxCipher = 3 * 1024 * 1024;
const maxBody = Math.ceil(maxCipher / 3) * 4 + 1024;
const hex64 = /^[a-f0-9]{64}$/;
const version = 1;
const dataPath = () => path.resolve(process.env.DATA_DIR || path.join(__dirname, '..','data'));
const dbPath = dir => path.join(dir, 'mark.sqlite');

function validate(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj).sort();
  if (keys.length === 4) {
    if (keys[1] !== 'deleteHash' || typeof obj.deleteHash !== 'string' || !hex64.test(obj.deleteHash)) return false;
    keys.splice(1, 1);
  }
  if (keys.length !== 3 || keys[0] !== 'cipher' || keys[1] !== 'iv' || keys[2] !== 'salt') return false;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value !== 'string') return false;
    const bytes = Buffer.from(value, 'base64');
    if (bytes.toString('base64') !== value) return false;
    if (key === 'cipher' ? bytes.length < 16 || bytes.length > maxCipher
        : bytes.length !== (key === 'iv' ? 12 : 16)) return false;
  }
  return true;
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

function store(db, id, body, created) {
  db.prepare('INSERT INTO capsules(id, iv, salt, cipher, created_ms, delete_hash) VALUES(?,?,?,?,?,?)')
    .run(id, Buffer.from(body.iv, 'base64'), Buffer.from(body.salt, 'base64'),
      Buffer.from(body.cipher, 'base64'), created, body.deleteHash ?? null);
}

function migrate(db, dir) {
  const previous = db.prepare('PRAGMA user_version').get().user_version;
  if (previous === version) return;
  if (previous !== 0) throw Error('Unsupported database version');
  db.exec(`
    CREATE TABLE capsules (
      id TEXT PRIMARY KEY CHECK(length(id)=32 AND id NOT GLOB '*[^a-f0-9]*'),
      iv BLOB NOT NULL CHECK(length(iv)=12),
      salt BLOB NOT NULL CHECK(length(salt)=16),
      cipher BLOB NOT NULL CHECK(length(cipher) BETWEEN 16 AND ${maxCipher}),
      created_ms INTEGER NOT NULL,
      delete_hash TEXT CHECK(length(delete_hash)=64 AND delete_hash NOT GLOB '*[^a-f0-9]*')
    ) STRICT;
    CREATE TABLE usage (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      records INTEGER NOT NULL CHECK(records>=0),
      bytes INTEGER NOT NULL CHECK(bytes>=0)
    ) STRICT;
    INSERT INTO usage VALUES(1, 0, 0);
    CREATE TRIGGER tally_insert AFTER INSERT ON capsules BEGIN
      UPDATE usage SET records=records+1, bytes=bytes+length(NEW.cipher);
    END;
    CREATE TRIGGER tally_delete AFTER DELETE ON capsules BEGIN
      UPDATE usage SET records=records-1, bytes=bytes-length(OLD.cipher);
    END;
    CREATE TRIGGER immutable BEFORE UPDATE ON capsules BEGIN
      SELECT RAISE(ABORT, 'Capsules are immutable');
    END;
  `);
  // Old deployments used one file per capsule. Import exactly once, without
  // mutating source files. Never re-import a deleted record on a later boot.
  for (const name of fs.readdirSync(dir)) {
    if (!/^[a-f0-9]{32}\.json$/.test(name)) continue;
    const file = path.join(dir, name);
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.size > maxBody) throw Error('Invalid legacy capsule file');
    let body;
    try { body = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { throw Error('Unreadable legacy capsule file'); }
    if (!validate(body)) throw Error('Invalid legacy capsule record');
    store(db, name.slice(0, 32), body, Math.floor(info.mtimeMs));
  }
  db.exec('PRAGMA user_version=' + version);
}

function limits() {
  const maxBytes = Number(process.env.MAX_CIPHER_BYTES || 512 * 1024 * 1024);
  const maxRecords = Number(process.env.MAX_CAPSULES || 10000);
  if (![maxBytes, maxRecords].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Invalid quota');
  return { maxBytes, maxRecords };
}

function openVault(dir, quota = limits()) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath(dir));
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON');
    transaction(db, () => migrate(db, dir));
    const usage = db.prepare('SELECT records, bytes FROM usage WHERE singleton=1');
    const read = db.prepare('SELECT iv, salt, cipher FROM capsules WHERE id=?');
    const del = db.prepare('DELETE FROM capsules WHERE id=? AND delete_hash=?');
    return {
      insert(body) {
        return transaction(db, () => {
          const stats = usage.get();
          if (stats.records >= quota.maxRecords ||
              stats.bytes + Buffer.byteLength(body.cipher, 'base64') > quota.maxBytes) return null;
          const id = randomBytes(16).toString('hex');
          store(db, id, body, Date.now());
          return id;
        });
      },
      read(id) {
        const row = read.get(id);
        return row && Object.fromEntries(Object.entries(row).map(([key, value]) =>
          [key, Buffer.from(value).toString('base64')]));
      },
      remove(id, token) {
        if (typeof token !== 'string' || !hex64.test(token)) return false;
        const hash = createHash('sha256').update(token, 'utf8').digest('hex');
        return del.run(id, hash).changes === 1;
      },
      close() { db.close(); }
    };
  } catch (err) {
    db.close();
    throw err;
  }
}

module.exports = { openVault, validate, dataPath, dbPath, limits, version, maxBody };