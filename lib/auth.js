// auth.js
// Cookie-based login sessions backed by the auth_sessions table. The browser
// holds only an opaque token (HttpOnly cookie); everything else is server
// side. No cookie-parser dependency - headers are parsed by hand.

const crypto = require('crypto');
const db = require('../db/init');

const COOKIE_NAME = 'ic_session';
const SESSION_DAYS = 7;

const insertAuthSession = db.prepare('INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)');
const getAuthSession = db.prepare(`
  SELECT s.token, s.expires_at, u.id, u.name, u.email, u.role
  FROM auth_sessions s JOIN users u ON u.id = s.user_id
  WHERE s.token = ?
`);
const deleteAuthSession = db.prepare('DELETE FROM auth_sessions WHERE token = ?');
const deleteExpiredSessions = db.prepare("DELETE FROM auth_sessions WHERE expires_at < datetime('now')");

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) {
    return out;
  }
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function createAuthSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  insertAuthSession.run(token, userId, expires.toISOString());
  // HttpOnly keeps the token out of reach of page JavaScript; SameSite=Lax
  // is fine because the frontend is served from this same origin.
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 60 * 60}`
  );
  return token;
}

function destroyAuthSession(req, res) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) {
    deleteAuthSession.run(token);
  }
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function publicUser(row) {
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

// Expired tokens would never validate anyway, but dropping the rows keeps the
// table small. Cheap on SQLite; fine to run on each authenticated request.
function requireAuth(req, res, next) {
  deleteExpiredSessions.run();
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) {
    const row = getAuthSession.get(token);
    if (row && new Date(row.expires_at) > new Date()) {
      req.user = publicUser(row);
      req.authToken = token;
      return next();
    }
  }
  return res.status(401).json({ error: 'Not logged in' });
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  return next();
}

module.exports = {
  COOKIE_NAME,
  createAuthSession,
  destroyAuthSession,
  requireAuth,
  requireAdmin,
  publicUser,
};
