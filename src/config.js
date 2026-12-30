import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidPhone, normalizePhone } from './identity.js';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Loader .env sederhana (tanpa dependency). Env asli tetap menang. */
export function loadEnvFile(envPath = path.join(rootDir, '.env')) {
  if (typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envPath);
      return;
    } catch {
      return; // .env tidak ada -> pakai default / env panel
    }
  }
  let text;
  try {
    text = fs.readFileSync(envPath, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function parseOwners(raw) {
  if (!raw) return [];
  const owners = [];
  for (const part of String(raw).split(',')) {
    if (!part.trim()) continue;
    const phone = normalizePhone(part);
    if (!phone || !isValidPhone(phone)) {
      throw new Error(
        `BOT_OWNER tidak valid: "${part.trim()}". Pakai format 62xxx tanpa + dan tanpa spasi.`,
      );
    }
    if (!owners.includes(phone)) owners.push(phone);
  }
  return owners;
}

/** Baca & validasi config dari env. Error jelas bila salah isi. */
export function loadConfig(env = process.env) {
  const authMode = String(env.AUTH_MODE || 'qr').toLowerCase();
  if (!['qr', 'pairing'].includes(authMode)) {
    throw new Error(`AUTH_MODE harus "qr" atau "pairing", bukan "${env.AUTH_MODE}".`);
  }

  const botPhoneNumber = normalizePhone(env.BOT_PHONE_NUMBER);
  if (authMode === 'pairing' && !isValidPhone(botPhoneNumber)) {
    throw new Error(
      'AUTH_MODE=pairing butuh BOT_PHONE_NUMBER valid (format 62xxx tanpa + dan tanpa spasi).',
    );
  }
  if (botPhoneNumber && !isValidPhone(botPhoneNumber)) {
    throw new Error('BOT_PHONE_NUMBER tidak valid. Pakai format 62xxx tanpa + dan tanpa spasi.');
  }

  const maxMediaMb = Number(env.MAX_MEDIA_MB || 50);
  if (!Number.isFinite(maxMediaMb) || maxMediaMb < 1 || maxMediaMb > 200) {
    throw new Error('MAX_MEDIA_MB harus angka 1-200.');
  }

  const prefix = String(env.PREFIX || '.');
  if (!prefix || prefix.length > 3 || /\s/.test(prefix)) {
    throw new Error('PREFIX harus 1-3 karakter tanpa spasi.');
  }

  return {
    botName: String(env.BOT_NAME || 'ViewOnce Bot'),
    prefix,
    authMode,
    botPhoneNumber,
    envOwners: parseOwners(env.BOT_OWNER),
    maxMediaBytes: Math.floor(maxMediaMb * 1024 * 1024),
    maxMediaMb,
    sessionDir: path.resolve(rootDir, env.SESSION_DIR || 'session'),
    dbFile: path.resolve(rootDir, env.DB_FILE || 'data/database.json'),
  };
}
