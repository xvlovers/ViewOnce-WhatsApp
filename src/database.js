import fs from 'node:fs';
import path from 'node:path';
import { isValidPhone, normalizePhone } from './identity.js';

// Database JSON simple dengan corrupt handle:
// - file korup/invalid (termasuk JSON berkomentar //) -> backup .bak-<timestamp>,
//   pulih ke default, tidak crash.
// - tulis atomik (tmp + rename) supaya tidak korup saat mati mendadak.
// - skema dinormalisasi: owners = array nomor valid, tanpa duplikat.

export function defaultDb() {
  return { owners: [], rvoTrigger: null };
}

/** Kata pemicu RVO valid: 2-20 karakter huruf/angka, lowercase. */
export function normalizeTriggerWord(raw) {
  if (typeof raw !== 'string') return null;
  const word = raw.trim().toLowerCase();
  return /^[a-z0-9]{2,20}$/.test(word) ? word : null;
}

export function normalizeDb(raw) {
  const owners = [];
  if (raw && Array.isArray(raw.owners)) {
    for (const entry of raw.owners) {
      // terima "628xxx" maupun "628xxx@s.whatsapp.net" (format lama)
      const phone = normalizePhone(String(entry).split('@')[0]);
      if (isValidPhone(phone) && !owners.includes(phone)) owners.push(phone);
    }
  }
  return { owners, rvoTrigger: normalizeTriggerWord(raw?.rvoTrigger) };
}

export class Database {
  constructor(filePath, logger = console) {
    this.filePath = filePath;
    this.logger = logger;
    this.data = defaultDb();
  }

  load() {
    if (!fs.existsSync(this.filePath)) {
      this.data = defaultDb();
      this.save();
      return this.data;
    }
    try {
      const text = fs.readFileSync(this.filePath, 'utf8');
      this.data = normalizeDb(JSON.parse(text));
    } catch (err) {
      const backup = `${this.filePath}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      try {
        fs.copyFileSync(this.filePath, backup);
      } catch {
        /* backup gagal pun bot tetap jalan dengan default */
      }
      this.logger.warn(
        `⚠️ Database korup (${err.message}). Backup disimpan ke ${backup}, database dipulihkan ke default.`,
      );
      this.data = defaultDb();
      this.save();
    }
    return this.data;
  }

  save() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2) + '\n');
    fs.renameSync(tmp, this.filePath); // atomik di filesystem yang sama
  }

  get owners() {
    return this.data.owners;
  }

  get rvoTrigger() {
    return this.data.rvoTrigger;
  }

  /** Atur kata pemicu RVO (null = nonaktif). @returns {boolean} valid? */
  setRvoTrigger(word) {
    if (word === null) {
      this.data.rvoTrigger = null;
      this.save();
      return true;
    }
    const normalized = normalizeTriggerWord(word);
    if (!normalized) return false;
    this.data.rvoTrigger = normalized;
    this.save();
    return true;
  }

  /** @returns {'added'|'exists'|'invalid'} */
  addOwner(phone) {
    const normalized = normalizePhone(phone);
    if (!isValidPhone(normalized)) return 'invalid';
    if (this.data.owners.includes(normalized)) return 'exists';
    this.data.owners.push(normalized);
    this.save();
    return 'added';
  }

  /** @returns {'removed'|'not-found'|'invalid'} */
  removeOwner(phone) {
    const normalized = normalizePhone(phone);
    if (!isValidPhone(normalized)) return 'invalid';
    const idx = this.data.owners.indexOf(normalized);
    if (idx === -1) return 'not-found';
    this.data.owners.splice(idx, 1);
    this.save();
    return 'removed';
  }
}
