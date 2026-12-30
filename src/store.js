// Cache pesan masuk (in-memory, terbatas).
//
// Kenapa perlu: pesan yang di-reply (quotedMessage) dari WhatsApp
// TIDAK membawa data unduhan view-once (url/directPath/mediaKey
// dikosongkan), jadi download dari quoted saja selalu gagal
// "data media kosong". Media hanya bisa diunduh dari pesan ASLI
// yang diterima bot. Store ini menyimpan pesan asli berdasarkan
// stanzaId supaya .rvo/trigger bisa mengambilnya lagi.
//
// Batasan jujur: cache hilang saat bot restart, dan media yang
// masuk saat bot offline tidak ada di cache. Untuk kasus itu bot
// membalas pesan error yang menjelaskan, bukan error generik.

const DEFAULT_MAX = 1000;

export class MessageStore {
  constructor(maxEntries = DEFAULT_MAX) {
    this.maxEntries = maxEntries;
    this.byKey = new Map(); // `${remoteJid}:${id}` -> message
    this.byId = new Map(); // id -> message (fallback lintas chat/LID)
  }

  put(m) {
    const id = m?.key?.id;
    if (!id || !m.message) return;
    const remoteJid = m.key.remoteJid || '';
    this.byKey.set(`${remoteJid}:${id}`, m);
    this.byId.set(id, m);
    // FIFO: buang yang paling lama bila melebihi batas.
    while (this.byId.size > this.maxEntries) {
      const oldestId = this.byId.keys().next().value;
      const oldest = this.byId.get(oldestId);
      this.byId.delete(oldestId);
      if (oldest) this.byKey.delete(`${oldest.key?.remoteJid || ''}:${oldestId}`);
    }
  }

  /** Cari pesan asli dari stanzaId pesan yang di-reply. */
  get(remoteJid, id) {
    if (!id) return null;
    return this.byKey.get(`${remoteJid || ''}:${id}`) || this.byId.get(id) || null;
  }

  get size() {
    return this.byId.size;
  }
}
