import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { handleCommand } from '../src/commands.js';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/database.js';
import { MessageStore } from '../src/store.js';

const BOT = '6281111111111';
const OWNER = '6282222222222';
const STRANGER = '6283333333333';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vobot-rvo-'));
  const db = new Database(path.join(dir, 'database.json'), { warn() {} });
  db.load();
  const config = loadConfig({ BOT_OWNER: OWNER });
  const sent = [];
  const sock = { sendMessage: async (jid, content, opts) => sent.push({ jid, content, opts }) };
  return { db, config, sock, sent, store: new MessageStore() };
}

const dm = (phone, text, contextInfo) => ({
  key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id: 'MSG1' },
  message: { extendedTextMessage: { text, contextInfo } },
});

// Quoted view-once ASLI dari WhatsApp: data unduhan dikosongkan.
const strippedQuote = {
  stanzaId: 'VO1',
  participant: `${STRANGER}@s.whatsapp.net`,
  quotedMessage: {
    viewOnceMessageV2: {
      message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 1000, caption: 'rahasia' } },
    },
  },
};

// Pesan asli yang diterima bot: data unduhan lengkap.
const originalMsg = {
  key: { remoteJid: `${OWNER}@s.whatsapp.net`, fromMe: false, id: 'VO1' },
  message: {
    viewOnceMessageV2: {
      message: {
        imageMessage: {
          mimetype: 'image/jpeg', fileLength: 1000, caption: 'rahasia',
          directPath: '/v/t62/fake', mediaKey: Buffer.from('k'),
        },
      },
    },
  },
};

test('quoted tanpa data unduhan + ada di cache -> download dari pesan asli', async () => {
  const ctx = setup();
  ctx.store.put(originalMsg);
  let downloadedFrom = null;
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(OWNER, '.rvo', strippedQuote),
    download: async (sourceMsg, extracted) => {
      downloadedFrom = sourceMsg;
      assert.equal(extracted.media.directPath, '/v/t62/fake');
      return Buffer.from('fake-image');
    },
  });
  assert.equal(downloadedFrom, originalMsg);
  assert.ok(Buffer.isBuffer(ctx.sent.at(-1).content.image));
});

test('quoted tanpa data unduhan + TIDAK ada di cache -> error jelas, bukan generik', async () => {
  const ctx = setup();
  let called = false;
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(OWNER, '.rvo', strippedQuote),
    download: async () => { called = true; return Buffer.from('x'); },
  });
  assert.equal(called, false);
  assert.match(ctx.sent.at(-1).content.text, /offline\/restart/);
  assert.doesNotMatch(ctx.sent.at(-1).content.text, /kosong\/rusak/);
});

test('download kosong -> reupload sekali -> sukses', async () => {
  const ctx = setup();
  ctx.store.put(originalMsg);
  let attempts = 0;
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(OWNER, '.rvo', strippedQuote),
    download: async () => (++attempts === 1 ? Buffer.alloc(0) : Buffer.from('fake-image')),
    reupload: async (sourceMsg) => sourceMsg, // server mengembalikan pesan segar
  });
  assert.equal(attempts, 2);
  assert.ok(Buffer.isBuffer(ctx.sent.at(-1).content.image));
});

test('download 404 + reupload gagal -> error kedaluwarsa yang jelas', async () => {
  const ctx = setup();
  ctx.store.put(originalMsg);
  const gone = Object.assign(new Error('gone'), { output: { statusCode: 404 } });
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(OWNER, '.rvo', strippedQuote),
    download: async () => { throw gone; },
    reupload: async () => { throw gone; },
  });
  assert.match(ctx.sent.at(-1).content.text, /kedaluwarsa/);
});

test('download kosong permanen -> error kosong yang jelas', async () => {
  const ctx = setup();
  ctx.store.put(originalMsg);
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(OWNER, '.rvo', strippedQuote),
    download: async () => Buffer.alloc(0),
    reupload: async (sourceMsg) => sourceMsg,
  });
  assert.match(ctx.sent.at(-1).content.text, /hasil unduhan kosong/);
});

test('bot hanya merespons owner: semua command non-owner diam total', async () => {
  const ctx = setup();
  ctx.db.setRvoTrigger('buka');
  for (const text of ['.menu', '.ping', '.owner', '.rvo', '.settpr buka', '.addowner 6284444444444', '.ngawur']) {
    await handleCommand({
      ...ctx, botPhone: BOT, m: dm(STRANGER, text, strippedQuote),
      download: async () => Buffer.from('x'),
    });
  }
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(STRANGER, 'buka', strippedQuote),
    download: async () => Buffer.from('x'),
  });
  assert.equal(ctx.sent.length, 0);
  // owner tetap dilayani normal
  await handleCommand({
    ...ctx, botPhone: BOT, m: dm(OWNER, '.ping'),
    download: async () => Buffer.from('x'),
  });
  assert.match(ctx.sent.at(-1).content.text, /Pong/);
});

test('MessageStore: batas FIFO + lookup stanzaId', () => {
  const store = new MessageStore(2);
  for (const id of ['A', 'B', 'C']) {
    store.put({ key: { remoteJid: 'x@s.whatsapp.net', id }, message: { conversation: id } });
  }
  assert.equal(store.size, 2);
  assert.equal(store.get('x@s.whatsapp.net', 'A'), null);
  assert.equal(store.get('x@s.whatsapp.net', 'C').message.conversation, 'C');
  assert.equal(store.get('lain@s.whatsapp.net', 'B').message.conversation, 'B'); // fallback byId
});
