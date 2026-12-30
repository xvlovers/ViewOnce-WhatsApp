// Identitas & validasi owner.
// Bot = owner: nomor bot sendiri otomatis owner (self mode).
// Owner tambahan dari env BOT_OWNER dan database (.addowner).
// Tangani LID: sender bisa @lid dengan nomor asli di *Alt.

/** Normalisasi nomor: buang +, spasi, -, (, ), dan suffix device :xx. */
export function normalizePhone(value) {
  if (value == null) return null;
  const digits = String(value).split(':')[0].replace(/\D/g, '');
  return digits || null;
}

/** Nomor valid: 8-15 digit, tidak diawali 0. */
export function isValidPhone(value) {
  const phone = normalizePhone(value);
  return !!phone && /^[1-9]\d{7,14}$/.test(phone);
}

/**
 * Ambil nomor telepon dari JID.
 * Mengembalikan null untuk @lid, @g.us, @newsletter, @broadcast, dll.
 */
export function jidToPhone(jid) {
  if (!jid || typeof jid !== 'string') return null;
  const [user, server] = jid.split('@');
  if (server !== 's.whatsapp.net' && server !== 'c.us') return null;
  const phone = normalizePhone(user);
  return isValidPhone(phone) ? phone : null;
}

/**
 * Kumpulkan kandidat nomor pengirim dari sebuah pesan.
 * - fromMe  -> nomor bot sendiri (bukan lawan chat)
 * - grup    -> participant / participantAlt
 * - DM      -> remoteJid / remoteJidAlt / participant
 */
export function resolveSenderCandidates(msg, botPhone) {
  const key = msg?.key || {};
  const candidates = new Set();
  const add = (jid) => {
    const phone = jidToPhone(jid);
    if (phone) candidates.add(phone);
  };

  if (key.fromMe) {
    if (botPhone) candidates.add(normalizePhone(botPhone));
    return [...candidates].filter(Boolean);
  }

  const remoteJid = key.remoteJid || '';
  if (remoteJid.endsWith('@g.us')) {
    add(key.participant);
    add(key.participantAlt);
  } else {
    add(key.remoteJid);
    add(key.remoteJidAlt);
    add(key.participant);
    add(key.participantAlt);
  }
  return [...candidates];
}

/** Apakah salah satu kandidat adalah owner? */
export function isOwner(candidates, { botPhone, envOwners = [], dbOwners = [] } = {}) {
  const owners = new Set(
    [botPhone, ...envOwners, ...dbOwners].map(normalizePhone).filter(Boolean),
  );
  return (candidates || []).some((c) => owners.has(normalizePhone(c)));
}

/**
 * Tentukan target .addowner/.delowner dari:
 * 1) argumen nomor, 2) mention, 3) reply/quote (contextInfo.participant).
 * Mengembalikan nomor valid atau null.
 */
export function extractTargetPhone(msg, argText = '') {
  const fromArg = normalizePhone(argText);
  if (isValidPhone(fromArg)) return fromArg;

  const contextInfo = getContextInfo(msg);
  for (const jid of contextInfo?.mentionedJid || []) {
    const phone = jidToPhone(jid);
    if (phone) return phone;
  }
  return (
    jidToPhone(contextInfo?.participant) ||
    jidToPhone(contextInfo?.participantAlt) ||
    null
  );
}

/** contextInfo dari pesan teks/caption apa pun. */
export function getContextInfo(msg) {
  const m = msg?.message || {};
  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.audioMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    null
  );
}
