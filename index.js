#!/usr/bin/env node
// ViewOnce Bot 1.2.0 — by XvLovers
// Bot WhatsApp simple: buka media view-once (owner-only).
import { startBot } from './src/bot.js';
import { loadConfig, loadEnvFile } from './src/config.js';
import { Database } from './src/database.js';

loadEnvFile();

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(`❌ Konfigurasi salah: ${err.message}`);
  console.error('   Cek file .env (contoh: .env.example), lalu jalankan lagi.');
  process.exit(1);
}

const db = new Database(config.dbFile);
db.load();

console.log(`👁 ${config.botName} 1.2.0 by XvLovers`);
console.log(`   Mode login: ${config.authMode} | Prefix: ${config.prefix}`);

startBot(config, db).catch((err) => {
  console.error('❌ Bot gagal start:', err);
  process.exit(1);
});
