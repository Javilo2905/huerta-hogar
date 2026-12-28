import fs from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

const AUTH_DIR = path.resolve(process.env.WA_AUTH_DIR || './.wa-auth');

let sock = null;
let status = 'disconnected'; // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
let qrDataUrl = null;
let connectedPhone = null;
let connectedName = '';
let lastError = '';
let liveGroups = [];
const liveInbox = [];
const liveOutbox = [];

const silentLogger = {
  level: 'silent',
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  child() {
    return silentLogger;
  },
};

export function isWhatsappConnected() {
  return status === 'connected' && Boolean(sock);
}

async function refreshGroups() {
  if (!sock || status !== 'connected') return;
  try {
    const map = await sock.groupFetchAllParticipating();
    liveGroups = Object.values(map || {}).map((g) => ({
      id: g.id,
      nombre: g.subject || g.id,
      miembros: Array.isArray(g.participants) ? g.participants.length : 0,
      activo: true,
    }));
  } catch (err) {
    lastError = err?.message || 'No se pudieron cargar los grupos';
  }
}

export async function connectWhatsapp() {
  if (status === 'connected' && sock) {
    return getWhatsappStatus();
  }
  if (status === 'connecting' || status === 'qr_ready') {
    return getWhatsappStatus();
  }

  status = 'connecting';
  qrDataUrl = null;
  lastError = '';

  try {
    await fs.mkdir(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    const client = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      printQRInTerminal: false,
      logger: silentLogger,
      browser: ['Huerta Hogar NOC', 'Chrome', '1.0.0'],
      syncFullHistory: false,
    });

    sock = client;
    client.ev.on('creds.update', saveCreds);

    client.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 1 });
          status = 'qr_ready';
        } catch {
          lastError = 'No se pudo generar imagen QR';
        }
      }

      if (connection === 'open') {
        status = 'connected';
        qrDataUrl = null;
        lastError = '';
        const rawId = client.user?.id || '';
        connectedPhone = rawId.split(':')[0].split('@')[0] || null;
        connectedName = client.user?.name || '';
        await refreshGroups();
      }

      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        sock = null;
        qrDataUrl = null;
        connectedPhone = null;
        connectedName = '';

        // Nunca borrar credenciales automáticamente salvo logout explícito
        if (code === DisconnectReason.loggedOut) {
          status = 'disconnected';
          lastError = 'Sesión cerrada desde el teléfono. Volvé a vincular con QR.';
        } else {
          status = 'disconnected';
          lastError = 'Conexión cerrada. Podés reconectar desde el panel.';
        }
      }
    });

    client.ev.on('messages.upsert', ({ messages }) => {
      for (const m of messages || []) {
        if (!m?.message || m.key?.fromMe) continue;
        const text =
          m.message.conversation ||
          m.message.extendedTextMessage?.text ||
          m.message.imageMessage?.caption ||
          '';
        if (!text) continue;
        const sender = m.pushName || (m.key?.remoteJid || '').split('@')[0] || 'Cliente';
        liveInbox.unshift({
          id: m.key?.id || String(Date.now()),
          cliente: sender,
          mensaje: text.slice(0, 220),
          hace: new Date().toLocaleTimeString('es-AR', {
            timeZone: 'America/Argentina/Buenos_Aires',
            hour: '2-digit',
            minute: '2-digit',
          }),
          estado: 'recibido',
        });
        if (liveInbox.length > 20) liveInbox.pop();
      }
    });

    // Esperar brevemente a que aparezca el primer QR o se abra la sesión
    for (let i = 0; i < 20; i++) {
      if (status === 'qr_ready' || status === 'connected') break;
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch (err) {
    status = 'disconnected';
    lastError = err?.message || 'Error al iniciar conexión de WhatsApp';
  }

  return getWhatsappStatus();
}

export async function logoutWhatsapp() {
  try {
    if (sock) {
      await sock.logout().catch(() => {});
      sock.end?.();
    }
  } finally {
    sock = null;
    status = 'disconnected';
    qrDataUrl = null;
    connectedPhone = null;
    connectedName = '';
    liveGroups = [];
    lastError = '';
    // Solo en logout explícito se limpian las credenciales para vincular otro número
    await fs.rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
  }
  return getWhatsappStatus();
}

export async function getWhatsappGroups() {
  if (status === 'connected' && sock) {
    if (liveGroups.length === 0) {
      await refreshGroups();
    }
    return liveGroups;
  }
  return [];
}

export async function sendWhatsappMessage(jid, text) {
  if (!sock || status !== 'connected') {
    throw new Error('WhatsApp no está conectado. Vinculá el número con el QR primero.');
  }
  await sock.sendMessage(jid, { text });
  const entry = {
    id: String(Date.now()),
    destino: jid,
    texto: text.slice(0, 140),
    timestamp: new Date().toISOString(),
  };
  liveOutbox.unshift(entry);
  if (liveOutbox.length > 20) liveOutbox.pop();
  return entry;
}

export function getWhatsappStatus(fallbackPhone = '') {
  return {
    mode: status === 'connected' ? 'baileys-live' : status,
    status,
    connected: status === 'connected',
    qrRequired: status === 'qr_ready',
    qrDataUrl,
    phone: connectedPhone || fallbackPhone || '',
    connectedName,
    lastError,
    sessionHealth: {
      status: status === 'connected' ? 'conectado' : status === 'qr_ready' ? 'esperando_qr' : 'desconectado',
      autoDeleteCredentials: false,
      note: 'Sesión protegida: las credenciales solo se limpian si hacés clic en Desvincular.',
    },
    inbox: status === 'connected' ? liveInbox : [],
    recentOutbox: liveOutbox.slice(0, 8),
    cooldownSeconds: 15,
  };
}
