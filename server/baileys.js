const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  saveWhatsAppSession,
  loadWhatsAppSession,
  deleteWhatsAppSession
} = require('./supabase');

let makeWASocket, DisconnectReason, useMultiFileAuthState, Browsers, fetchLatestBaileysVersion;
let baileysLoadError = null;
let cachedWaVersion = null;
let cachedWaVersionAt = 0;

async function loadBaileys() {
  if (makeWASocket && useMultiFileAuthState) {
    return true;
  }
  try {
    const baileys = await import('@whiskeysockets/baileys');
    makeWASocket = baileys.default || baileys.makeWASocket;
    DisconnectReason = baileys.DisconnectReason;
    useMultiFileAuthState = baileys.useMultiFileAuthState;
    Browsers = baileys.Browsers;
    fetchLatestBaileysVersion = baileys.fetchLatestBaileysVersion;
    baileysLoadError = null;
    return true;
  } catch (err1) {
    try {
      const baileys = require('@whiskeysockets/baileys');
      makeWASocket = baileys.default || baileys.makeWASocket;
      DisconnectReason = baileys.DisconnectReason;
      useMultiFileAuthState = baileys.useMultiFileAuthState;
      Browsers = baileys.Browsers;
      fetchLatestBaileysVersion = baileys.fetchLatestBaileysVersion;
      baileysLoadError = null;
      return true;
    } catch (err2) {
      baileysLoadError = err1 || err2;
      console.warn('[Baileys] Error cargando @whiskeysockets/baileys:', (err1 && err1.message) || (err2 && err2.message));
      return false;
    }
  }
}

async function resolveLatestWaVersion() {
  if (cachedWaVersion && Date.now() - cachedWaVersionAt < 6 * 60 * 60 * 1000) {
    return cachedWaVersion;
  }
  if (typeof fetchLatestBaileysVersion !== 'function') return null;
  try {
    const res = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
    ]);
    if (res && Array.isArray(res.version)) {
      cachedWaVersion = res.version;
      cachedWaVersionAt = Date.now();
      return cachedWaVersion;
    }
  } catch (_) {}
  return cachedWaVersion;
}

// Intentar carga síncrona inmediata si el entorno lo soporta
try {
  const baileys = require('@whiskeysockets/baileys');
  makeWASocket = baileys.default || baileys.makeWASocket;
  DisconnectReason = baileys.DisconnectReason;
  useMultiFileAuthState = baileys.useMultiFileAuthState;
  Browsers = baileys.Browsers;
} catch (e) {
  // ESM en Node requiere dynamic import(), se resuelve con loadBaileys()
}

loadBaileys().catch(() => {});

function parsePdfBuffer(pdfInput) {
  if (Buffer.isBuffer(pdfInput)) {
    return pdfInput;
  }
  if (typeof pdfInput === 'string') {
    let clean = pdfInput.trim();
    // jsPDF output('datauristring') format: "data:application/pdf;filename=...;base64,JVBER..."
    // Standard data URI format: "data:application/pdf;base64,JVBER..."
    if (clean.includes(';base64,')) {
      clean = clean.split(';base64,').pop();
    } else if (clean.startsWith('data:')) {
      clean = clean.replace(/^data:[^,]+,/, '');
    }
    clean = clean.replace(/\s+/g, '');
    const buf = Buffer.from(clean, 'base64');
    if (!buf.length || buf.toString('utf8', 0, 5) !== '%PDF-') {
      throw new Error('El archivo generado no es un PDF válido.');
    }
    return buf;
  }
  throw new Error('Formato de PDF inválido para enviar.');
}

class BaileysManager {
  constructor() {
    this.socket = null;
    this.status = 'DESCONECTADO'; // 'DESCONECTADO' | 'ESPERANDO_QR' | 'CONECTANDO' | 'CONECTADO'
    this.qrRaw = null;
    this.qrDataUrl = null;
    this.connectedNumber = null;
    this.hasSavedSession = false;
    this.manualDisconnect = false;
    this.isStarting = false;
    this.initPromise = null;
    this.reconnectAttempts = 0;
    this.lastDisconnectReason = null;
    this.lastSendAt = 0;
    this.minSendIntervalMs = 1500;
    this.reconnectTimeout = null;
    this.saveDebounceTimeout = null;
    this.authDir = this.resolveAuthDir();
  }

  resolveAuthDir() {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
    const baseDir = isServerless ? os.tmpdir() : process.cwd();
    let authDir = path.join(baseDir, 'baileys_auth_info');
    try {
      if (!fs.existsSync(authDir)) {
        fs.mkdirSync(authDir, { recursive: true });
      }
    } catch (e) {
      authDir = path.join(os.tmpdir(), 'baileys_auth_info');
      try {
        if (!fs.existsSync(authDir)) {
          fs.mkdirSync(authDir, { recursive: true });
        }
      } catch (e2) {}
    }
    return authDir;
  }

  backupAuthFiles() {
    try {
      if (!fs.existsSync(this.authDir)) return null;
      const entries = fs.readdirSync(this.authDir);
      const files = {};
      for (const file of entries) {
        if (file.endsWith('.json')) {
          const fullPath = path.join(this.authDir, file);
          try {
            files[file] = fs.readFileSync(fullPath, 'utf8');
          } catch (e) {}
        }
      }
      if (!files['creds.json']) return null;
      try {
        const parsed = JSON.parse(files['creds.json']);
        const hasIdentity = Boolean(parsed?.me?.id || parsed?.registered || this.connectedNumber);
        if (!hasIdentity) return null;
      } catch (_) {
        return null;
      }
      return files;
    } catch (err) {
      console.warn('[Baileys] Error leyendo authDir para backup:', err.message);
      return null;
    }
  }

  restoreAuthFiles(files) {
    try {
      if (!files || typeof files !== 'object' || !files['creds.json']) return false;
      if (!fs.existsSync(this.authDir)) {
        fs.mkdirSync(this.authDir, { recursive: true });
      }
      for (const [file, content] of Object.entries(files)) {
        if (typeof content === 'string' && file.endsWith('.json')) {
          const fullPath = path.join(this.authDir, file);
          fs.writeFileSync(fullPath, content, 'utf8');
        }
      }
      return true;
    } catch (err) {
      console.warn('[Baileys] Error restaurando authDir desde backup:', err.message);
      return false;
    }
  }

  async persistSession() {
    if (this.manualDisconnect) return false;
    const files = this.backupAuthFiles();
    if (!files || !files['creds.json']) return false;
    try {
      this.hasSavedSession = true;
      const ok = await saveWhatsAppSession({
        connectedNumber: this.connectedNumber,
        files,
        savedAt: new Date().toISOString()
      });
      if (ok) {
        console.log(`[Baileys] 💾 Sesión guardada de forma persistente (+${this.connectedNumber || 'OK'}).`);
      }
      return ok;
    } catch (err) {
      console.warn('[Baileys] Error persistiendo sesión en Supabase:', err.message);
      return false;
    }
  }

  async restoreSessionFromRemote(options = {}) {
    if (this.manualDisconnect && !options.ignoreManualFlag) return false;
    const forceRemote = Boolean(options.forceRemote);
    const localCreds = path.join(this.authDir, 'creds.json');
    if (!forceRemote && fs.existsSync(localCreds)) {
      try {
        const raw = fs.readFileSync(localCreds, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed?.me?.id || parsed?.registered) {
          if (parsed?.me?.id) {
            this.connectedNumber = parsed.me.id.split(':')[0].replace(/\D/g, '');
          }
          this.hasSavedSession = true;
          return true;
        }
      } catch (e) {}
    }

    try {
      const remoteSession = await loadWhatsAppSession();
      if (remoteSession && remoteSession.files && remoteSession.files['creds.json']) {
        const restored = this.restoreAuthFiles(remoteSession.files);
        if (restored) {
          if (remoteSession.connectedNumber) {
            this.connectedNumber = remoteSession.connectedNumber;
          } else {
            try {
              const parsed = JSON.parse(remoteSession.files['creds.json']);
              if (parsed?.me?.id) {
                this.connectedNumber = parsed.me.id.split(':')[0].replace(/\D/g, '');
              }
            } catch (_) {}
          }
          this.hasSavedSession = true;
          console.log(`[Baileys] 🔄 Sesión restaurada de la base de datos (+${this.connectedNumber || ''}).`);
          return true;
        }
      }
    } catch (err) {
      console.warn('[Baileys] Error cargando sesión remota:', err.message);
    }
    return false;
  }

  async autoStartSavedSession() {
    try {
      const restored = await this.restoreSessionFromRemote();
      if (restored && !this.manualDisconnect) {
        const isTest =
          process.env.NODE_ENV === 'test' ||
          Boolean(process.env.NODE_TEST_CONTEXT) ||
          (Array.isArray(process.argv) && process.argv.some((a) => /test/i.test(a)));
        if (!isTest) {
          await this.init(10000);
        }
        return true;
      }
    } catch (err) {
      console.warn('[Baileys] Error en autoStartSavedSession:', err.message);
    }
    return false;
  }

  async ensureConnected(waitMs = 10000) {
    if (this.status === 'CONECTADO' && this.socket) return true;
    if (this.manualDisconnect) return false;
    const restored = await this.restoreSessionFromRemote();
    if (!restored && !this.hasSavedSession && !this.connectedNumber) {
      return false;
    }
    await this.init(waitMs);
    if (this.status === 'CONECTADO' && this.socket) return true;
    const deadline = Date.now() + Math.min(waitMs, 8000);
    while (Date.now() < deadline && this.status === 'CONECTANDO') {
      await new Promise((r) => setTimeout(r, 300));
      if (this.status === 'CONECTADO' && this.socket) return true;
    }
    return this.status === 'CONECTADO' && Boolean(this.socket);
  }

  async clearSavedSession() {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.saveDebounceTimeout) {
      clearTimeout(this.saveDebounceTimeout);
      this.saveDebounceTimeout = null;
    }
    if (this.socket) {
      try {
        this.socket.ev.removeAllListeners('connection.update');
        this.socket.ev.removeAllListeners('creds.update');
        this.socket.end(undefined);
      } catch (e) {}
      this.socket = null;
    }

    // 1. Limpiar directorio local
    try {
      if (fs.existsSync(this.authDir)) {
        fs.rmSync(this.authDir, { recursive: true, force: true });
      }
    } catch (e) {}

    // 2. Limpiar sesión en Supabase
    try {
      await deleteWhatsAppSession();
    } catch (e) {}

    // 3. Resetear memoria
    this.status = 'DESCONECTADO';
    this.connectedNumber = null;
    this.hasSavedSession = false;
    this.qrRaw = null;
    this.qrDataUrl = null;
    this.isStarting = false;
    console.log('[Baileys] 🗑️ Sesión desvinculada y limpiada tanto local como remotamente.');
  }

  getStatus() {
    return {
      status: this.status,
      connectedNumber: this.connectedNumber,
      hasSavedSession: Boolean(this.hasSavedSession || this.connectedNumber),
      tieneQr: Boolean(this.qrDataUrl),
      qrDataUrl: this.qrDataUrl,
      baileysAvailable: Boolean(makeWASocket && useMultiFileAuthState),
      lastDisconnectReason: this.lastDisconnectReason,
      reconnectAttempts: this.reconnectAttempts,
      loadError: baileysLoadError ? baileysLoadError.message : null
    };
  }

  async getStatusAsync() {
    if (this.status === 'DESCONECTADO' && !this.isStarting && !this.manualDisconnect) {
      const restored = await this.restoreSessionFromRemote();
      if (restored) {
        const isTest =
          process.env.NODE_ENV === 'test' ||
          Boolean(process.env.NODE_TEST_CONTEXT) ||
          (Array.isArray(process.argv) && process.argv.some((a) => /test/i.test(a)));
        if (!isTest) {
          await this.init(5000);
        }
      }
    }
    return this.getStatus();
  }

  async init(waitForQrMs = 8000) {
    this.manualDisconnect = false;
    await loadBaileys();
    if (!makeWASocket || !useMultiFileAuthState) {
      const detail = baileysLoadError ? `: ${baileysLoadError.message}` : '';
      throw new Error(`La librería Baileys no está disponible en este servidor${detail}.`);
    }

    if (this.status === 'CONECTADO' && this.socket) {
      return this.getStatus();
    }
    if (this.status === 'ESPERANDO_QR' && this.qrDataUrl && this.socket) {
      return this.getStatus();
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.authDir = this.resolveAuthDir();

    // Intentar restaurar sesión de Supabase si en este contenedor aún no existe
    await this.restoreSessionFromRemote({ ignoreManualFlag: true });

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    if (this.socket) {
      try {
        this.socket.ev.removeAllListeners('connection.update');
        this.socket.ev.removeAllListeners('creds.update');
        this.socket.end(undefined);
      } catch (e) {}
      this.socket = null;
    }

    this.isStarting = true;
    this.status = 'CONECTANDO';

    this.initPromise = new Promise(async (resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          this.isStarting = false;
          this.initPromise = null;
          resolve(this.getStatus());
        }
      };

      const timer = setTimeout(() => {
        finish();
      }, waitForQrMs);

      try {
        const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
        const waVersion = await resolveLatestWaVersion();

        const sockConfig = {
          auth: state,
          logger: pino({ level: 'silent' }),
          browser: Browsers ? Browsers.ubuntu('Chrome') : ['CHapp ERP', 'Chrome', '1.0.0'],
          syncFullHistory: false,
          shouldSyncHistoryMessage: () => false,
          markOnlineOnConnect: false,
          generateHighQualityLinkPreview: false,
          defaultQueryTimeoutMs: 60000,
          keepAliveIntervalMs: 25000,
          emitOwnEvents: false,
          retryRequestDelayMs: 250
        };
        if (waVersion) sockConfig.version = waVersion;

        const sock = makeWASocket(sockConfig);

        this.socket = sock;

        sock.ev.on('creds.update', async () => {
          try {
            await saveCreds();
            // Guardar credenciales de forma persistente con debounce
            if (this.saveDebounceTimeout) clearTimeout(this.saveDebounceTimeout);
            this.saveDebounceTimeout = setTimeout(() => {
              this.persistSession().catch(() => {});
            }, 1000);
          } catch (err) {
            console.error('[Baileys] Error guardando credenciales:', err.message);
          }
        });

        sock.ev.on('connection.update', async (update) => {
          const { connection, lastDisconnect, qr } = update;

          if (qr) {
            this.qrRaw = qr;
            try {
              this.qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 });
              this.status = 'ESPERANDO_QR';
              console.log('[Baileys] 📱 Nuevo código QR generado para vinculación.');
              clearTimeout(timer);
              finish();
            } catch (qrErr) {
              console.error('[Baileys] Error renderizando QR en base64:', qrErr);
            }
          }

          if (connection === 'open') {
            this.status = 'CONECTADO';
            this.manualDisconnect = false;
            this.hasSavedSession = true;
            this.reconnectAttempts = 0;
            this.lastDisconnectReason = null;
            this.qrRaw = null;
            this.qrDataUrl = null;
            const userJid = sock.user?.id || '';
            this.connectedNumber = userJid.split(':')[0].replace(/\D/g, '') || this.connectedNumber;
            console.log(`[Baileys] ✅ WhatsApp conectado exitosamente como: +${this.connectedNumber}`);
            clearTimeout(timer);
            await this.persistSession();
            finish();
          }

          if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            this.socket = null;
            this.qrRaw = null;
            this.qrDataUrl = null;

            // Solo limpiar sesión si fue cerrada manualmente por el usuario.
            // Si existe sesión guardada, mantenerla activa y reconectar automáticamente tras redeploy/push.
            if (this.manualDisconnect) {
              this.status = 'DESCONECTADO';
              finish();
              return;
            }

            const isLoggedOut = statusCode === DisconnectReason?.loggedOut || statusCode === 401;
            if (isLoggedOut) {
              this.lastDisconnectReason = `Sesión cerrada o revocada (código ${statusCode}). Escanee el QR nuevamente.`;
              console.warn(`[Baileys] ⚠️ Sesión revocada desde el teléfono (código ${statusCode}). Limpiando credenciales para generar nuevo QR.`);
              await this.clearSavedSession();
              finish();
              return;
            }

            const keepSessionActive = Boolean(this.hasSavedSession || this.connectedNumber);
            this.lastDisconnectReason = `Conexión interrumpida (código ${statusCode || 'desconocido'}).`;
            console.log(`[Baileys] 🔌 Conexión cerrada (código: ${statusCode}). Mantener sesión activa: ${keepSessionActive}`);

            if (keepSessionActive) {
              this.status = 'CONECTANDO';
              this.reconnectAttempts += 1;
              const backoffMs = Math.min(30000, 3500 * Math.pow(2, Math.min(this.reconnectAttempts - 1, 3)));
              this.reconnectTimeout = setTimeout(async () => {
                this.isStarting = false;
                this.initPromise = null;
                await this.restoreSessionFromRemote({ forceRemote: true }).catch(() => {});
                this.init(8000).catch((e) => console.error('[Baileys] Error reintentando conexión:', e));
              }, backoffMs);
            } else {
              this.status = 'DESCONECTADO';
              finish();
            }
          }
        });
      } catch (err) {
        clearTimeout(timer);
        this.status = 'DESCONECTADO';
        console.error('[Baileys] Error inicializando socket:', err);
        finish();
      }
    });
    return this.initPromise;
  }

  async disconnect() {
    this.manualDisconnect = true;
    await this.clearSavedSession();
    return { ok: true, status: 'DESCONECTADO' };
  }

  async sendPdf(phone, pdfInput, filename = 'documento.pdf', caption = '') {
    await loadBaileys();
    if ((!this.socket || this.status !== 'CONECTADO') && !this.manualDisconnect) {
      await this.ensureConnected(12000);
    }
    if (!this.socket || this.status !== 'CONECTADO') {
      throw new Error('WhatsApp de la compañía no está conectado. Por favor vincule el dispositivo escaneando el código QR.');
    }

    let clean = String(phone || '').replace(/\D/g, '');
    if (!clean) {
      throw new Error('El contacto no tiene un número celular válido.');
    }
    if (clean.length < 7) {
      throw new Error('El teléfono no es válido para WhatsApp (mínimo 7 dígitos).');
    }

    // Formateo celular Colombia: 10 dígitos iniciando en 3 -> 573XXXXXXXXX
    if (clean.length === 10 && clean.startsWith('3')) {
      clean = '57' + clean;
    }

    const jid = `${clean}@s.whatsapp.net`;
    const buffer = parsePdfBuffer(pdfInput);

    if (typeof this.socket.onWhatsApp === 'function') {
      try {
        const lookup = await this.socket.onWhatsApp(jid);
        if (Array.isArray(lookup) && lookup.length > 0 && lookup[0] && lookup[0].exists === false) {
          throw new Error(`El número +${clean} no parece estar registrado en WhatsApp.`);
        }
      } catch (lookupErr) {
        if (lookupErr && /no parece estar registrado/.test(lookupErr.message)) throw lookupErr;
      }
    }

    let finalFilename = filename || 'documento.pdf';
    if (!finalFilename.toLowerCase().endsWith('.pdf')) {
      finalFilename += '.pdf';
    }

    // Ritmo moderado entre envíos para reducir riesgo de bloqueo del número
    const elapsed = Date.now() - this.lastSendAt;
    if (this.lastSendAt > 0 && elapsed < this.minSendIntervalMs) {
      await new Promise((r) => setTimeout(r, this.minSendIntervalMs - elapsed));
    }

    try {
      try {
        await this.socket.sendPresenceUpdate('composing', jid);
      } catch (e) {}

      const msg = await this.socket.sendMessage(jid, {
        document: buffer,
        mimetype: 'application/pdf',
        fileName: finalFilename,
        caption: caption || ''
      });
      this.lastSendAt = Date.now();

      try {
        await this.socket.sendPresenceUpdate('paused', jid);
      } catch (e) {}

      return {
        ok: true,
        to: clean,
        messageId: msg?.key?.id,
        filename: finalFilename
      };
    } catch (err) {
      console.error('[Baileys] Error enviando PDF a ' + jid + ':', err);
      throw new Error('Error enviando documento por WhatsApp: ' + (err.message || String(err)));
    }
  }
}

const baileysManager = new BaileysManager();

// Intentar restaurar y reconectar sesión guardada de forma asíncrona al iniciar
baileysManager.autoStartSavedSession().catch(() => {});

module.exports = {
  baileysManager,
  BaileysManager,
  parsePdfBuffer
};
