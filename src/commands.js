import {
  extractTargetPhone,
  getContextInfo,
  isOwner,
  normalizePhone,
  resolveSenderCandidates,
} from './identity.js';
import { extractViewOnce } from './media.js';
import { normalizeTriggerWord } from './database.js';
import { KIND_LABEL, menuText, msg, ownerText } from './ui.js';

export const COMMAND_ALIASES = {
  menu: 'menu',
  help: 'menu',
  ping: 'ping',
  owner: 'owner',
  rvo: 'rvo',
  rvov2: 'rvo',
  rvoowner: 'rvo',
  addowner: 'addowner',
  delowner: 'delowner',
  removeowner: 'delowner',
  settpr: 'settpr',
};

export const RESERVED_TRIGGER_WORDS = new Set([
  ...Object.keys(COMMAND_ALIASES),
  'off',
  'reset',
]);

export function validateTriggerWord(raw, prefix) {
  const input = String(raw || '').trim();
  if (!input || /\s/.test(input) || (prefix && input.startsWith(prefix))) {
    return { ok: false, reason: 'invalid' };
  }
  const word = normalizeTriggerWord(input);
  if (!word) return { ok: false, reason: 'invalid' };
  if (RESERVED_TRIGGER_WORDS.has(word)) return { ok: false, reason: 'reserved' };
  return { ok: true, word };
}

export function extractText(m) {
  const message = m?.message || {};
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    ''
  );
}

export function parseCommand(text, prefix) {
  if (!text || !text.startsWith(prefix)) return null;
  const body = text.slice(prefix.length).trim();
  if (!body) return null;
  const [rawName, ...rest] = body.split(/\s+/);
  const name = COMMAND_ALIASES[rawName.toLowerCase()];
  if (!name) return { name: null, rawName: rawName.toLowerCase(), args: rest.join(' ') };
  return { name, rawName: rawName.toLowerCase(), args: rest.join(' ') };
}

function findFileSha256(msg) {
  if (!msg || typeof msg !== 'object') return null;
  let cur = msg;
  const wrappers = [
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'ephemeralMessage',
  ];
  for (let i = 0; i < 5; i++) {
    const w = wrappers.find((k) => cur[k]?.message);
    if (w) {
      cur = cur[w].message;
      continue;
    }
    break;
  }
  const fields = ['imageMessage', 'videoMessage', 'audioMessage'];
  for (const f of fields) {
    const sha = cur[f]?.fileSha256;
    if (!sha) continue;
    if (Buffer.isBuffer(sha)) return sha.toString('hex');
    if (sha instanceof Uint8Array) return Buffer.from(sha).toString('hex');
    if (typeof sha === 'string') {
      try {
        return Buffer.from(sha, 'base64').toString('hex');
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function sendDisappearingMenu(sock, jid, text, duration = 30) {
  const messageId = 'menu-' + Date.now();
  const content = {
    extendedTextMessage: {
      text,
      previewType: 0,
      contextInfo: {
        expiration: 0,
        ephemeralSettingTimestamp: Date.now(),
        disappearingMode: {
          initiator: 0,
          trigger: 1,
        },
        afterReadDuration: duration,
      },
      inviteLinkGroupTypeV2: 0,
    },
  };
  await sock.relayMessage(jid, content, { messageId });
}

export async function handleCommand({ sock, m, config, db, botPhone, download, reupload, store }) {
  const jid = m?.key?.remoteJid;
  if (!jid) return;
  const text = extractText(m);
  const parsed = parseCommand(text, config.prefix);

  const candidates = resolveSenderCandidates(m, botPhone);
  const owner = isOwner(candidates, {
    botPhone,
    envOwners: config.envOwners,
    dbOwners: db.owners,
  });

  if (!owner) return;

  const reply = (text) => sock.sendMessage(jid, { text }, { quoted: m });

  async function openViewOnce({ targetJid, caption, quotedReply }) {
    const contextInfo = getContextInfo(m);
    const quotedMessage = contextInfo?.quotedMessage;

    let original = store?.get(jid, contextInfo?.stanzaId) || null;

    if (!original?.message) {
      const rvoRec = globalThis.__rvoMessageStore?.get(contextInfo?.stanzaId);
      if (rvoRec?.message) {
        original = { message: rvoRec.message, key: rvoRec.key };
      }
    }

    if (!original?.message && quotedMessage) {
      const sha = findFileSha256(quotedMessage);
      if (sha) {
        const byHash = globalThis.__rvoHashStore?.get(sha);
        if (byHash?.message) {
          original = { message: byHash.message, key: byHash.key };
        }
      }
    }

    let sourceMsg = null;
    let extracted = null;
    if (original?.message) {
      const fromOriginal = extractViewOnce(original.message, config.maxMediaBytes);
      if (fromOriginal.ok) {
        sourceMsg = original;
        extracted = fromOriginal;
      }
    }
    if (!extracted) {
      const fromQuoted = extractViewOnce(quotedMessage, config.maxMediaBytes);
      if (!fromQuoted.ok) return reply(`❌ ${fromQuoted.message}`);
      extracted = fromQuoted;
      sourceMsg = {
        key: {
          remoteJid: jid,
          id: contextInfo.stanzaId || m.key.id,
          fromMe: false,
          participant: contextInfo.participant,
        },
        message: quotedMessage,
      };
    }

    if (extracted.kind === 'text') {
      const fullCaption = caption(extracted);
      const opts = quotedReply ? { quoted: m } : {};
      await sock.sendMessage(targetJid, { text: fullCaption }, opts);
      return;
    }

    let buffer = null;
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        buffer = await download(sourceMsg, extracted);
      } catch (err) {
        lastError = err;
        buffer = null;
      }
      if (buffer && buffer.length > 0) break;
      console.warn(
        `[RVO] download ${attempt === 0 ? 'gagal/kosong' : 'tetap gagal'} ` +
          `kind=${extracted.kind} bytes=${buffer?.length ?? 0} ` +
          `status=${lastError?.output?.statusCode ?? lastError?.status ?? '-'} ` +
          `dariCache=${sourceMsg === original}`,
      );
      if (attempt === 0 && typeof reupload === 'function') {
        try {
          const refreshed = await reupload(sourceMsg);
          const reExtracted = extractViewOnce(refreshed?.message, config.maxMediaBytes);
          if (refreshed?.message && reExtracted.ok) {
            sourceMsg = refreshed;
            extracted = reExtracted;
            continue;
          }
          lastError = lastError || new Error('reupload tidak mengembalikan media valid');
        } catch (err) {
          lastError = err;
        }
      }
      break;
    }

    if (!buffer || buffer.length === 0) {
      const status = lastError?.output?.statusCode ?? lastError?.status;
      if (status === 404 || status === 410) return reply(msg.rvoExpired);
      return reply(lastError ? msg.rvoFail : msg.rvoEmpty);
    }
    if (buffer.length > config.maxMediaBytes) {
      return reply(
        `❌ Media terlalu besar (${(buffer.length / 1024 / 1024).toFixed(1)} MB, batas ${config.maxMediaMb} MB).`,
      );
    }

    const fullCaption = caption(extracted);
    const opts = quotedReply ? { quoted: m } : {};
    if (extracted.kind === 'image') {
      await sock.sendMessage(targetJid, { image: buffer, caption: fullCaption }, opts);
    } else if (extracted.kind === 'video') {
      await sock.sendMessage(
        targetJid,
        { video: buffer, caption: fullCaption, mimetype: extracted.mime },
        opts,
      );
    } else {
      await sock.sendMessage(
        targetJid,
        { audio: buffer, mimetype: extracted.mime, ptt: extracted.ptt },
        opts,
      );
      await sock.sendMessage(targetJid, { text: fullCaption }, opts);
    }
  }

  if (!parsed) {
    const trigger = db.rvoTrigger;
    if (!trigger || !owner) return;
    if (text.trim().toLowerCase() !== trigger) return;
    const contextInfo = getContextInfo(m);
    if (!contextInfo?.quotedMessage) return;
    if (!botPhone) return reply(msg.error);
    const senderPhone = candidates.find((c) => c && c !== normalizePhone(botPhone));
    const fromLabel = m.key.fromMe
      ? `nomor bot sendiri${jid.endsWith('@g.us') ? ' · grup' : ''}`
      : jid.endsWith('@g.us')
        ? `grup${senderPhone ? ` · ${senderPhone}` : ''}`
        : senderPhone || 'chat pribadi';
    try {
      await openViewOnce({
        targetJid: `${normalizePhone(botPhone)}@s.whatsapp.net`,
        quotedReply: false,
        caption: (extracted) =>
          msg.triggerCaption(KIND_LABEL[extracted.kind], fromLabel, extracted.caption),
      });
    } catch (err) {
      console.error('[TRIGGER ERROR]', err);
      try {
        await reply(msg.error);
      } catch {}
    }
    return;
  }

  try {
    if (!parsed.name) {
      await reply(msg.unknown(config.prefix));
      return;
    }

    switch (parsed.name) {
      case 'menu': {
        const menu = menuText({
          botName: config.botName,
          prefix: config.prefix,
          isOwnerUser: owner,
          rvoTrigger: db.rvoTrigger,
        });
        await sendDisappearingMenu(sock, jid, menu, 30);
        break;
      }

      case 'ping': {
        const start = Date.now();
        await reply(msg.ping(Date.now() - start));
        break;
      }

      case 'owner': {
        await reply(
          ownerText({
            botPhone,
            envOwners: config.envOwners,
            dbOwners: db.owners,
            isOwnerUser: owner,
          }),
        );
        break;
      }

      case 'addowner': {
        const target = extractTargetPhone(m, parsed.args);
        if (!target) return reply(msg.addOwnerUsage);
        if (target === normalizePhone(botPhone)) return reply(msg.addOwnerBot);
        if (config.envOwners.includes(target)) return reply(msg.addOwnerExists(target));
        const result = db.addOwner(target);
        if (result === 'invalid') return reply(msg.invalidNumber);
        return reply(result === 'exists' ? msg.addOwnerExists(target) : msg.addOwnerOk(target));
      }

      case 'delowner': {
        const target = extractTargetPhone(m, parsed.args);
        if (!target) return reply(msg.delOwnerUsage);
        if (target === normalizePhone(botPhone)) return reply(msg.delOwnerBot);
        if (config.envOwners.includes(target)) return reply(msg.delOwnerEnv);
        const result = db.removeOwner(target);
        if (result === 'invalid') return reply(msg.invalidNumber);
        return reply(
          result === 'not-found' ? msg.delOwnerNotFound(target) : msg.delOwnerOk(target),
        );
      }

      case 'settpr': {
        const arg = parsed.args.trim();
        if (!arg) return reply(msg.settprShow(config.prefix, db.rvoTrigger));
        if (['off', 'reset'].includes(arg.toLowerCase())) {
          db.setRvoTrigger(null);
          return reply(msg.settprOff);
        }
        const check = validateTriggerWord(arg, config.prefix);
        if (!check.ok) {
          return reply(
            check.reason === 'reserved'
              ? msg.settprReserved(arg.trim().toLowerCase())
              : msg.settprInvalid,
          );
        }
        db.setRvoTrigger(check.word);
        return reply(msg.settprOk(check.word));
      }

      case 'rvo': {
        await openViewOnce({
          targetJid: jid,
          quotedReply: true,
          caption: (extracted) =>
            msg.rvoCaption(KIND_LABEL[extracted.kind], extracted.caption),
        });
        break;
      }
    }
  } catch (err) {
    console.error('[COMMAND ERROR]', err);
    try {
      await reply(msg.error);
    } catch {}
  }
}