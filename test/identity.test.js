import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractTargetPhone,
  isOwner,
  jidToPhone,
  resolveSenderCandidates,
} from '../src/identity.js';

const BOT = '6281111111111';
const OWNER = '6282222222222';
const STRANGER = '6283333333333';
const ctx = { botPhone: BOT, envOwners: [OWNER], dbOwners: ['6284444444444'] };

test('jidToPhone menolak LID/grup/newsletter', () => {
  assert.equal(jidToPhone('6282222222222@s.whatsapp.net'), OWNER);
  assert.equal(jidToPhone('6282222222222:5@s.whatsapp.net'), OWNER);
  assert.equal(jidToPhone('123456789@lid'), null);
  assert.equal(jidToPhone('120363000000@g.us'), null);
  assert.equal(jidToPhone('123@newsletter'), null);
});

test('bot = owner: fromMe resolve ke nomor bot, bukan lawan chat', () => {
  const m = { key: { fromMe: true, remoteJid: `${STRANGER}@s.whatsapp.net` } };
  const candidates = resolveSenderCandidates(m, BOT);
  assert.deepEqual(candidates, [BOT]);
  assert.equal(isOwner(candidates, ctx), true);
});

test('LID di grup: nomor asli dari participantAlt', () => {
  const m = {
    key: {
      fromMe: false,
      remoteJid: '120363000000@g.us',
      participant: '987654321@lid',
      participantAlt: `${OWNER}@s.whatsapp.net`,
    },
  };
  assert.equal(isOwner(resolveSenderCandidates(m, BOT), ctx), true);
});

test('LID di DM: nomor asli dari remoteJidAlt', () => {
  const m = {
    key: { fromMe: false, remoteJid: '987654321@lid', remoteJidAlt: `${OWNER}@s.whatsapp.net` },
  };
  assert.equal(isOwner(resolveSenderCandidates(m, BOT), ctx), true);
});

test('owner env & database lolos, non-owner ditolak', () => {
  const dm = (phone) => ({ key: { fromMe: false, remoteJid: `${phone}@s.whatsapp.net` } });
  assert.equal(isOwner(resolveSenderCandidates(dm(OWNER), BOT), ctx), true);
  assert.equal(isOwner(resolveSenderCandidates(dm('6284444444444'), BOT), ctx), true);
  assert.equal(isOwner(resolveSenderCandidates(dm(STRANGER), BOT), ctx), false);
});

test('extractTargetPhone: argumen, mention, reply', () => {
  assert.equal(extractTargetPhone({}, '+62 822-2222-2222'), OWNER);
  const mention = {
    message: {
      extendedTextMessage: {
        text: '.addowner',
        contextInfo: { mentionedJid: [`${OWNER}@s.whatsapp.net`] },
      },
    },
  };
  assert.equal(extractTargetPhone(mention, ''), OWNER);
  const reply = {
    message: {
      extendedTextMessage: {
        text: '.addowner',
        contextInfo: { participant: `${OWNER}@s.whatsapp.net`, quotedMessage: {} },
      },
    },
  };
  assert.equal(extractTargetPhone(reply, ''), OWNER);
  assert.equal(extractTargetPhone({}, 'bukan-nomor'), null);
});
