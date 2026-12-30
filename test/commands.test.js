import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { handleCommand, parseCommand } from '../src/commands.js';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/database.js';

const BOT = '6281111111111';
const OWNER = '6282222222222';
const STRANGER = '6283333333333';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vobot-cmd-'));
  const db = new Database(path.join(dir, 'database.json'), { warn() {} });
  db.load();
  const config = loadConfig({ BOT_OWNER: OWNER });
  const sent = [];
  const sock = {
    sendMessage: async (jid, content, opts) => sent.push({ jid, content, opts }),
  };
  return { db, config, sock, sent };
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
          mimetype: 'image/jpeg',
          fileLength: 1000,
          url: 'https://example.invalid/x',
          mediaKey: Buffer.from('k'),
          caption: 'rahasia',
        },
      },
    },
  },
};

test('parser: prefix, alias lama, command asing, bukan command', () => {
  assert.equal(parseCommand('.rvo', '.').name, 'rvo');
  assert.equal(parseCommand('.rvov2', '.').name, 'rvo');
  assert.equal(parseCommand('.rvoowner', '.').name, 'rvo');
  assert.equal(parseCommand('.removeowner 628', '.').name, 'delowner');
  assert.equal(parseCommand('.delowner', '.').name, 'delowner');
  assert.equal(parseCommand('.menu', '.').name, 'menu');
  assert.equal(parseCommand('.ngawur', '.').name, null);
  assert.equal(parseCommand('halo .rvo', '.'), null);
  assert.equal(parseCommand('.', '.'), null);
});

test('config invalid ditolak dengan error jelas', () => {
  assert.throws(() => loadConfig({ AUTH_MODE: 'pairing' }), /BOT_PHONE_NUMBER/);
  assert.throws(() => loadConfig({ BOT_OWNER: 'abc' }), /BOT_OWNER/);
  assert.throws(() => loadConfig({ MAX_MEDIA_MB: '9999' }), /MAX_MEDIA_MB/);
});

test('.rvo owner: media dibuka & dikirim ke chat asal', async () => {
  const { db, config, sock, sent } = setup();
  await handleCommand({
    sock, db, config, botPhone: BOT,
    m: dm(OWNER, '.rvov2', voQuote),
    download: async () => Buffer.from('fake-image'),
  });
  assert.equal(sent.length, 1);
  assert.ok(Buffer.isBuffer(sent[0].content.image));
  assert.match(sent[0].content.caption, /View-once dibuka/);
  assert.match(sent[0].content.caption, /rahasia/);
});

test('.rvo non-owner: diam total, download tidak dipanggil', async () => {
  const { db, config, sock, sent } = setup();
  let called = false;
  await handleCommand({
    sock, db, config, botPhone: BOT,
    m: dm(STRANGER, '.rvo', voQuote),
    download: async () => { called = true; return Buffer.from('x'); },
  });
  assert.equal(called, false);
  assert.equal(sent.length, 0); // bot hanya merespons owner
});

test('.rvo self mode: command fromMe dari nomor bot lolos', async () => {
  const { db, config, sock, sent } = setup();
  const m = {
    key: { remoteJid: `${STRANGER}@s.whatsapp.net`, fromMe: true, id: 'SELF1' },
    message: { extendedTextMessage: { text: '.rvo', contextInfo: voQuote } },
  };
  await handleCommand({
    sock, db, config, botPhone: BOT, m,
    download: async () => Buffer.from('fake-image'),
  });
  assert.ok(Buffer.isBuffer(sent[0].content.image));
});

test('.rvo tanpa reply / download gagal / buffer kosong -> error jelas', async () => {
  const { db, config, sock, sent } = setup();
  const base = { sock, db, config, botPhone: BOT };
  await handleCommand({ ...base, m: dm(OWNER, '.rvo'), download: async () => Buffer.from('x') });
  assert.match(sent.at(-1).content.text, /Reply dulu/);
  await handleCommand({
    ...base, m: dm(OWNER, '.rvo', voQuote),
    download: async () => { throw new Error('expired'); },
  });
  assert.match(sent.at(-1).content.text, /Gagal mengunduh/);
  await handleCommand({
    ...base, m: dm(OWNER, '.rvo', voQuote), download: async () => Buffer.alloc(0),
  });
  assert.match(sent.at(-1).content.text, /hasil unduhan kosong/);
});

test('.addowner/.delowner via argumen + proteksi bot & env owner', async () => {
  const { db, config, sock, sent } = setup();
  const base = { sock, db, config, botPhone: BOT, download: async () => Buffer.from('x') };
  await handleCommand({ ...base, m: dm(OWNER, '.addowner 6284444444444') });
  assert.deepEqual(db.owners, ['6284444444444']);
  await handleCommand({ ...base, m: dm(OWNER, `.delowner ${BOT}`) });
  assert.match(sent.at(-1).content.text, /tidak bisa dihapus/);
  await handleCommand({ ...base, m: dm(OWNER, `.delowner ${OWNER}`) });
  assert.match(sent.at(-1).content.text, /BOT_OWNER/);
  const before = sent.length;
  await handleCommand({ ...base, m: dm(STRANGER, '.addowner 6285555555555') });
  assert.equal(sent.length, before); // non-owner: diam total
  assert.deepEqual(db.owners, ['6284444444444']);
});

test('.owner: non-owner diam total, owner lihat daftar', async () => {
  const { db, config, sock, sent } = setup();
  const base = { sock, db, config, botPhone: BOT, download: async () => Buffer.from('x') };
  await handleCommand({ ...base, m: dm(STRANGER, '.owner') });
  assert.equal(sent.length, 0);
  await handleCommand({ ...base, m: dm(OWNER, '.owner') });
  assert.ok(sent.at(-1).content.text.includes(OWNER));
});

test('.ping & .menu jalan, balasan bot bukan command (anti-loop)', async () => {
  const { db, config, sock, sent } = setup();
  const base = { sock, db, config, botPhone: BOT, download: async () => Buffer.from('x') };
  await handleCommand({ ...base, m: dm(STRANGER, '.ping') });
  assert.equal(sent.length, 0); // non-owner tidak dijawab
  await handleCommand({ ...base, m: dm(OWNER, '.ping') });
  assert.match(sent.at(-1).content.text, /Pong/);
  await handleCommand({ ...base, m: dm(OWNER, '.menu') });
  assert.match(sent.at(-1).content.text, /XvLovers/);
  assert.ok(!sent.at(-1).content.text.startsWith('.'));
});
