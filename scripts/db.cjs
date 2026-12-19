'use strict';

const { DatabaseSync, backup } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { dataPath, dbPath, version, limits } = require('../backend/db.cjs');

function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  if (db.prepare('PRAGMA user_version').get().user_version !== version) {
    db.close();
    throw Error('Unexpected schema version');
  }
  return db;
}

function check(db) {
  const rows = db.prepare('PRAGMA integrity_check').all();
  if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw Error('Integrity check failed');
  const mismatch = db.prepare(`
    SELECT 1 AS mismatch WHERE NOT EXISTS (
      SELECT 1 FROM usage WHERE singleton=1
      AND records=(SELECT count(*) FROM capsules)
      AND bytes=(SELECT coalesce(sum(length(cipher)),0) FROM capsules)
    )
  `).get();
  if (mismatch) throw Error('Usage counters do not match capsule data');
}

async function main() {
  const cmd = process.argv[2];
  if (!['stats','check','backup'].includes(cmd)) throw Error('Usage: node scripts/db.cjs stats|check [snapshot]|backup');
  const file = cmd === 'check' && process.argv[3] ? path.resolve(process.argv[3]) : dbPath(dataPath());
  if (!fs.existsSync(file)) throw Error('No database found. Check DATA_DIR and start the server once.');
  const db = inspect(file);
  try {
    if (cmd === 'stats') {
      const usage = db.prepare('SELECT records, bytes AS cipherBytes FROM usage WHERE singleton=1').get();
      console.log(JSON.stringify({ schema: version, ...usage, ...limits() }, null, 2));
      return;
    }
    check(db);
    if (cmd === 'check') return console.log('Integrity and accounting OK');
    const target = path.join(dataPath(), 'backups');
    fs.mkdirSync(target, { recursive: true, mode: 0o700 });
    const dest = path.join(target, 'mark-' + Date.now() + '-' + randomUUID() + '.sqlite');
    await backup(db, dest);
    const copy = inspect(dest);
    try { check(copy); } finally { copy.close(); }
    console.log('Verified snapshot:', dest);
  } finally {
    db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});