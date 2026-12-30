import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Database, normalizeDb } from '../src/database.js';

function tempDb(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vobot-'));
  const file = path.join(dir, 'database.json');
  if (content !== undefined) fs.writeFileSync(file, content);
  const logs = [];
  const db = new Database(file, { warn: (m) => logs.push(m) });
  return { db, file, dir, logs };
}

test('database belum ada -> dibuat default', () => {
  const { db, file } = tempDb(undefined);
  db.load();
  assert.deepEqual(db.owners, []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { owners: [], rvoTrigger: null });
});

test('JSON korup -> backup .bak + pulih default, tidak crash', () => {
  const { db, file, dir, logs } = tempDb('{ ini bukan json !!!');
  db.load();
  assert.deepEqual(db.owners, []);
  assert.equal(logs.length, 1);
  const backups = fs.readdirSync(dir).filter((f) => f.includes('.bak-'));
  assert.equal(backups.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { owners: [], rvoTrigger: null });
});

test('JSON berkomentar // (kasus bot lama) -> backup + pulih', () => {
  const { db, dir } = tempDb('// DATABASE\n{ "owners": [] }');
  db.load();
  assert.deepEqual(db.owners, []);
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.bak-')).length, 1);
});

test('normalizeDb: format lama JID, dedupe, buang invalid', () => {
  const out = normalizeDb({
    owners: ['6282222222222@s.whatsapp.net', '6282222222222', 'abc', 123, null],
  });
  assert.deepEqual(out, { owners: ['6282222222222'], rvoTrigger: null });
  assert.deepEqual(normalizeDb(null), { owners: [], rvoTrigger: null });
  assert.deepEqual(normalizeDb({ owners: 'bukan-array' }), { owners: [], rvoTrigger: null });
});

test('addOwner/removeOwner + persist atomik', () => {
  const { db, file } = tempDb('{"owners":[]}');
  db.load();
  assert.equal(db.addOwner('6282222222222'), 'added');
  assert.equal(db.addOwner('6282222222222'), 'exists');
  assert.equal(db.addOwner('abc'), 'invalid');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).owners, ['6282222222222']);
  assert.equal(db.removeOwner('6282222222222'), 'removed');
  assert.equal(db.removeOwner('6282222222222'), 'not-found');
});
