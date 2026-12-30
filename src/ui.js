export function menuText({ botName, prefix, isOwnerUser, rvoTrigger }) {
  const p = prefix;
  const lines = [botName, ''];
  lines.push(`${p}menu`, `${p}ping`, `${p}owner`);
  if (isOwnerUser) {
    lines.push(
      '',
      'owner:',
      `${p}rvo — buka view-once (reply medianya)`,
      `${p}addowner — tambah owner`,
      `${p}delowner — hapus owner`,
      `${p}settpr — trigger otomatis`,
    );
    if (rvoTrigger) lines.push('', `trigger: ${rvoTrigger}`);
  }
  lines.push('', `cara pakai: reply view-once, kirim ${p}rvo`);
  return lines.join('\n');
}

export const msg = {
  ownerOnly: 'khusus owner',
  unknown: (prefix) => `command tidak dikenal. ketik ${prefix}menu`,
  ping: (ms) => `pong ${ms}ms`,
  rvoCaption: (kind, caption) => caption || '',
  rvoFail: 'gagal download. coba lagi.',
  rvoExpired: 'media expired. minta pengirim kirim ulang.',
  rvoEmpty: 'media kosong. minta pengirim kirim ulang.',
  addOwnerUsage: 'reply/mention/nomor target. contoh: .addowner 628xxx',
  delOwnerUsage: 'reply/mention/nomor target. contoh: .delowner 628xxx',
  addOwnerOk: (phone) => `${phone} ditambah sebagai owner`,
  addOwnerExists: (phone) => `${phone} sudah owner`,
  addOwnerBot: 'nomor bot otomatis owner',
  delOwnerOk: (phone) => `${phone} dihapus dari owner`,
  delOwnerNotFound: (phone) => `${phone} bukan owner`,
  delOwnerBot: 'nomor bot tidak bisa dihapus',
  delOwnerEnv: 'owner dari .env. hapus dari sana lalu restart.',
  settprShow: (prefix, current) =>
    current
      ? `trigger: ${current}\n\nkirim "${current}" sambil reply view-once\nmatikan: ${prefix}settpr off`
      : `trigger belum diatur\natur: ${prefix}settpr buka`,
  settprOk: (word) => `trigger: ${word}\n\nkirim "${word}" sambil reply view-once`,
  settprOff: 'trigger dimatikan',
  settprInvalid: 'format salah. pakai 1 kata, 2-20 huruf/angka, tanpa prefix',
  settprReserved: (word) => `"${word}" bentrok dengan command. pakai kata lain.`,
  triggerCaption: (kind, fromLabel, caption) => {
    const head = `${kind} dari ${fromLabel}`;
    return caption ? `${head}\n\n${caption}` : head;
  },
  invalidNumber: 'nomor tidak valid. format 62xxx',
  error: 'error. cek log bot.',
};

export function ownerText({ botPhone, envOwners, dbOwners, isOwnerUser }) {
  if (!isOwnerUser) {
    const total = new Set([botPhone, ...envOwners, ...dbOwners].filter(Boolean)).size;
    return `bot ini punya ${total} owner`;
  }
  const lines = ['owner:'];
  if (botPhone) lines.push(`  ${botPhone} (bot)`);
  for (const phone of envOwners) lines.push(`  ${phone} (env)`);
  for (const phone of dbOwners) lines.push(`  ${phone} (db)`);
  if (!botPhone && envOwners.length === 0 && dbOwners.length === 0) {
    lines.push('  (kosong)');
  }
  return lines.join('\n');
}

export const KIND_LABEL = { image: 'foto', video: 'video', audio: 'audio', text: 'teks' };