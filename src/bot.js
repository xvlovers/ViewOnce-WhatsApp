import {
  DisconnectReason,
  downloadContentFromMessage,
  fetchLatestBaileysVersion,
  makeWASocket,
  toBuffer,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import { handleCommand } from './commands.js';
import { jidToPhone } from './identity.js';
import { MessageStore } from './store.js';
import { attachRvoSocket } from './rvo-hook.js';

const silentLogger = {
  level: 'silent',
  child: () => silentLogger,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
};

const MAX_RECONNECT = 10;

export async function startBot(config, db) {
  let sock = null;
  let reconnectAttempts = 0;
  let pairingRequested = false;
  let stopped = false;
  const store = new MessageStore();

  async function connect() {
    let state, saveCreds;
    try {
      ({ state, saveCreds } = await useMultiFileAuthState(config.sessionDir));
    } catch (err) {
      console.error(
        `❌ Session rusak/tidak bisa dibaca di "${config.sessionDir}": ${err.message}\n` +
          '   Hapus folder session itu, lalu jalankan bot lagi untuk pairing ulang.',
      );
      process.exitCode = 1;
      stopped = true;
      return;
    }

    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {
      version = undefined;
    }

    sock = makeWASocket({
      version,
      auth: state,
      logger: silentLogger,
      browser: ['Ubuntu', 'Chrome', '20.0.04'],
      markOnlineOnConnect: false,
    });

    attachRvoSocket(sock);
    global.mainSock = sock;

    sock.ev.on('creds.update', saveCreds);

    if (config.authMode === 'pairing' && !state.creds.registered && !pairingRequested) {
      pairingRequested = true;
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(config.botPhoneNumber);
          const pretty = code?.match(/.{1,4}/g)?.join('-') || code;
          console.log(`🔑 Pairing code untuk ${config.botPhoneNumber}: ${pretty}`);
          console.log('   WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon.');
        } catch (err) {
          console.error(`❌ Gagal meminta pairing code: ${err.message}`);
          console.error('   Cek BOT_PHONE_NUMBER, hapus folder session, lalu restart bot.');
        }
      }, 3000);
    }

    sock.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr && config.authMode === 'qr') {
        console.log('📷 Scan QR ini: WhatsApp > Perangkat tertaut > Tautkan perangkat');
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'open') {
        reconnectAttempts = 0;
        const botPhone = jidToPhone(sock.user?.id);
        console.log(`✅ ${config.botName} terhubung${botPhone ? ` sebagai ${botPhone}` : ''}.`);
        console.log(`   Bot = owner otomatis. Ketik ${config.prefix}menu untuk mulai.`);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        if (stopped) return;

        if (
          statusCode === DisconnectReason.loggedOut ||
          statusCode === DisconnectReason.badSession
        ) {
          console.error(
            '❌ Session tidak berlaku (logged out / rusak). Hapus folder session, ' +
              'lalu jalankan bot lagi untuk pairing ulang.',
          );
          process.exitCode = 1;
          stopped = true;
          return;
        }

        reconnectAttempts += 1;
        if (reconnectAttempts > MAX_RECONNECT) {
          console.error(
            `❌ Gagal reconnect ${MAX_RECONNECT}x berturut-turut. Bot berhenti; ` +
              'cek koneksi internet lalu jalankan lagi.',
          );
          process.exitCode = 1;
          stopped = true;
          return;
        }
        const delay = Math.min(2000 * 2 ** (reconnectAttempts - 1), 30000);
        console.log(
          `🔄 Koneksi terputus (kode ${statusCode ?? '?'}). Reconnect ${reconnectAttempts}/${MAX_RECONNECT} dalam ${delay / 1000} detik...`,
        );
        try {
          sock.ws?.close();
        } catch {}
        setTimeout(() => {
          if (!stopped) connect().catch((err) => console.error('❌ Reconnect error:', err));
        }, delay);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      for (const m of messages) store.put(m);
      if (type !== 'notify') return;
      const botPhone = jidToPhone(sock.user?.id) || config.botPhoneNumber;
      for (const m of messages) {
        const jid = m.key?.remoteJid || '';
        if (
          !m.message ||
          jid === 'status@broadcast' ||
          jid.endsWith('@newsletter') ||
          jid.endsWith('@broadcast')
        ) {
          continue;
        }
        await handleCommand({
          sock,
          m,
          config,
          db,
          botPhone,
          store,
          download: async (sourceMsg, extracted) => {
            const stream = await downloadContentFromMessage(
              extracted.media,
              extracted.kind,
              {},
            );
            return toBuffer(stream);
          },
          reupload: (sourceMsg) => sock.updateMediaMessage(sourceMsg),
        }).catch((err) => console.error('[MESSAGE ERROR]', err));
      }
    });
  }

  await connect();
}