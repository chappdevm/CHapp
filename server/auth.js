const crypto = require('crypto');

const TOKEN_PREFIX = 'chapp_session_';
const COOKIE_NAME = 'chapp_session';
const DEFAULT_TTL_SECONDS = 60 * 60 * 24; // 24h
const REMEMBER_TTL_SECONDS = 60 * 60 * 24 * 7; // 7d

function getSigningKey() {
  const seed =
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    'chapp-erp-local-session-secret-v1';
  return crypto.createHash('sha256').update(`chapp-hmac-key:${seed}`).digest();
}

function toBase64Url(bufOrStr) {
  return Buffer.from(bufOrStr)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(str) {
  const norm = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, 'base64');
}

function signPayload(encodedPayload) {
  return toBase64Url(crypto.createHmac('sha256', getSigningKey()).update(encodedPayload).digest());
}

function createSessionToken(user, remember = true) {
  const ttlSec = remember ? REMEMBER_TTL_SECONDS : DEFAULT_TTL_SECONDS;
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    uid: Number(user && user.id) || 1,
    email: String((user && user.email) || ''),
    role: String((user && user.role) || 'Usuario'),
    iat: nowSec,
    exp: nowSec + ttlSec
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = signPayload(encoded);
  return {
    token: `${TOKEN_PREFIX}${encoded}.${sig}`,
    maxAge: ttlSec
  };
}

function verifySessionToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const token = rawToken.trim();
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const rest = token.slice(TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0 || dotIdx === rest.length - 1) return null;

  const encoded = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  const expectedSig = signPayload(encoded);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payload = JSON.parse(fromBase64Url(encoded).toString('utf8'));
    if (!payload || typeof payload !== 'object') return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || Number(payload.exp) < nowSec) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch (_) {
      out[key] = val;
    }
  }
  return out;
}

function extractSessionFromReq(req) {
  if (!req || !req.headers) return null;
  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    const session = verifySessionToken(bearerToken);
    if (session) return session;
  }
  const cookies = parseCookies(req.headers.cookie || req.headers.Cookie || '');
  if (cookies[COOKIE_NAME]) {
    const session = verifySessionToken(cookies[COOKIE_NAME]);
    if (session) return session;
  }
  return null;
}

function isSecureRequest(req) {
  const proto = req && req.headers && (req.headers['x-forwarded-proto'] || '');
  return Boolean(process.env.VERCEL || String(proto).includes('https'));
}

function buildSessionCookie(token, maxAgeSec, req) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec || DEFAULT_TTL_SECONDS))}`
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function buildClearSessionCookie(req) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function sanitizeUser(u) {
  if (!u || typeof u !== 'object') return u;
  const { password, password_hash, secret, token, ...safe } = u;
  return safe;
}

module.exports = {
  COOKIE_NAME,
  TOKEN_PREFIX,
  createSessionToken,
  verifySessionToken,
  extractSessionFromReq,
  buildSessionCookie,
  buildClearSessionCookie,
  sanitizeUser
};
