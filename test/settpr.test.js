import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { handleCommand, validateTriggerWord } from '../src/commands.js';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/database.js';

const BOT = '6281111111111';
const OWNER = '6282222222222';
const STRANGER = '6283333333333';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vobot-settpr-'));
  const dbFile = path.join(dir, 'database.json');
  const db = new Database(dbFile, { warn() {} });
  db.load();
  const config = loadConfig({ BOT_OWNER: OWNER });
  const sent = [];
  const sock = { sendMessage: async (jid, content, opts) => sent.push({ jid, content, opts }) };
  return { db, dbFile, config, sock, sent };
}

const dm = (phone, text, contextInfo) => ({
  key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id: 'MSG1' },
  message: { extendedTextMessage: { text, contextInfo } },
});

const voQuote = {
  stanzaId: 'VO1',
  participant: `${STRANGER}@s.whatsapp.net`,
  quotedMessage: {
    viewOnceMessageV2: {
      message: {
        imageMessage: {
          mimetype: 'image/jpeg', fileLength: 1000,
          url: 'https://example.invalid/x', mediaKey: Buffer.from('k'),
          caption: 'rahasia',
        },
      },
    },
  },
};

const run = (ctx, m, download = async () => Buffer.from('fake-image')) =>
  handleCommand({ sock: ctx.sock, db: ctx.db, config: ctx.config, botPhone: BOT, m, download });

test('.settpr tanpa argumen: tampilkan status + cara pakai', async () => {
  const ctx = setup();
  await run(ctx, dm(OWNER, '.settpr'));
  assert.match(ctx.sent.at(-1).content.text, /belum diatur/);
  assert.match(ctx.sent.at(-1).content.text, /\.settpr buka/);
});

test('.settpr buka: tersimpan persisten, lalu .settpr menampilkan & off mematikan', async () => {
  const ctx = setup();
  await run(ctx, dm(OWNER, '.settpr buka'));
  assert.equal(ctx.db.rvoTrigger, 'buka');
  assert.match(ctx.sent.at(-1).content.text, /diatur: \*buka\*/);
  // persisten: database baru dari file yang sama membaca trigger
  const db2 = new Database(ctx.dbFile, { warn() {} });
  db2.load();
  assert.equal(db2.rvoTrigger, 'buka');
  await run(ctx, dm(OWNER, '.settpr'));
  assert.match(ctx.sent.at(-1).content.text, /saat ini: \*buka\*/);
  await run(ctx, dm(OWNER, '.settpr off'));
  assert.equal(ctx.db.rvoTrigger, null);
  assert.match(ctx.sent.at(-1).content.text, /dimatikan/);
  await run(ctx, dm(OWNER, '.settpr BUKA'));
  assert.equal(ctx.db.rvoTrigger, 'buka'); // disimpan lowercase
  await run(ctx, dm(OWNER, '.settpr reset'));
  assert.equal(ctx.db.rvoTrigger, null);
});

test('.settpr validasi: bentrok command & kata invalid ditolak', async () => {
  const ctx = setup();
  for (const bad of ['.settpr menu', '.settpr rvo', '.settpr ping', '.settpr settpr']) {
    await run(ctx, dm(OWNER, bad));
    assert.match(ctx.sent.at(-1).content.text, /bentrok/, bad);
    assert.equal(ctx.db.rvoTrigger, null);
  }
  for (const bad of ['.settpr .buka', '.settpr b', '.settpr dua kata', '.settpr buka!', '.settpr ' + 'x'.repeat(21)]) {
    await run(ctx, dm(OWNER, bad));
    assert.match(ctx.sent.at(-1).content.text, /tidak valid/, bad);
    assert.equal(ctx.db.rvoTrigger, null);
  }
  assert.deepEqual(validateTriggerWord('buka2', '.'), { ok: true, word: 'buka2' });
});

test('.settpr non-owner: diam total', async () => {
  const ctx = setup();
  await run(ctx, dm(STRANGER, '.settpr buka'));
  assert.equal(ctx.sent.length, 0);
  assert.equal(ctx.db.rvoTrigger, null);
});

test('trigger: owner reply view-once + "buka" -> hasil ke nomor bot sendiri', async () => {
  const ctx = setup();
  await run(ctx, dm(OWNER, '.settpr buka'));
  ctx.sent.length = 0;
  await run(ctx, dm(OWNER, 'buka', voQuote));
  assert.equal(ctx.sent.length, 1);
  assert.equal(ctx.sent[0].jid, `${BOT}@s.whatsapp.net`); // ke nomor bot, bukan chat asal
  assert.ok(Buffer.isBuffer(ctx.sent[0].content.image));
  assert.match(ctx.sent[0].content.caption, /View-once dibuka/);
  assert.match(ctx.sent[0].content.caption, new RegExp(OWNER));
});

test('trigger case-insensitive + trim, dan fromMe nomor bot lolos', async () => {
  const ctx = setup();
  ctx.db.setRvoTrigger('buka');
  await run(ctx, dm(OWNER, '  BuKa  ', voQuote));
  assert.equal(ctx.sent.at(-1).jid, `${BOT}@s.whatsapp.net`);
  const self = {
    key: { remoteJid: `${STRANGER}@s.whatsapp.net`, fromMe: true, id: 'SELF1' },
    message: { extendedTextMessage: { text: 'buka', contextInfo: voQuote } },
  };
  await run(ctx, self);
  assert.equal(ctx.sent.at(-1).jid, `${BOT}@s.whatsapp.net`);
  assert.ok(Buffer.isBuffer(ctx.sent.at(-1).content.image));
});

test('trigger tidak jalan: non-owner, tanpa reply, kata beda, belum diatur', async () => {
  const ctx = setup();
  let downloads = 0;
  const dl = async () => { downloads++; return Buffer.from('x'); };
  // belum diatur
  await run(ctx, dm(OWNER, 'buka', voQuote), dl);
  ctx.db.setRvoTrigger('buka');
  // non-owner mengetik kata yang sama sambil reply view-once
  await run(ctx, dm(STRANGER, 'buka', voQuote), dl);
  // owner tanpa reply
  await run(ctx, dm(OWNER, 'buka'), dl);
  // owner kata tidak persis
  await run(ctx, dm(OWNER, 'buka dong', voQuote), dl);
  await run(ctx, dm(OWNER, '.buka', voQuote), dl);
  assert.equal(downloads, 0);
  // diam saja, tidak spam — satu-satunya balasan adalah ".buka"
  // sebagai command asing (perilaku lama), bukan hasil trigger.
  assert.equal(ctx.sent.length, 1);
  assert.match(ctx.sent[0].content.text, /tidak dikenal/);
});

test('.rvo lama tetap jalan setelah settpr diatur', async () => {
  const ctx = setup();
  ctx.db.setRvoTrigger('buka');
  await run(ctx, dm(OWNER, '.rvov2', voQuote));
  assert.equal(ctx.sent.at(-1).jid, `${OWNER}@s.whatsapp.net`); // .rvo ke chat asal
  assert.ok(Buffer.isBuffer(ctx.sent.at(-1).content.image));
});
