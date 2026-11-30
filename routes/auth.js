// auth.js
// Signup, login, logout, current-user, and profile routes.

const express = require('express');
const router = express.Router();
const db = require('../db/init');
const { hashPassword, verifyPassword } = require('../lib/passwords');
const { createAuthSession, destroyAuthSession, requireAuth, publicUser } = require('../lib/auth');

const getUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
const getUserById = db.prepare('SELECT * FROM users WHERE id = ?');
const insertUser = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)');
const updateUserName = db.prepare('UPDATE users SET name = ? WHERE id = ?');
const updateUserPassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
const countUserSessions = db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?');
const countUserAnswers = db.prepare(`
  SELECT COUNT(*) AS count, AVG(score_technical) AS avg_technical,
         AVG(score_structure) AS avg_structure, AVG(score_clarity) AS avg_clarity
  FROM qa_pairs WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)
`);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.post('/signup', (req, res) => {
  const { name, email, password } = req.body || {};
  if (typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'name is required' });
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    return res.status(400).json({ error: 'a valid email is required' });
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'password must be at least 8 characters' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (getUserByEmail.get(normalizedEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }
  const info = insertUser.run(normalizedEmail, name.trim(), hashPassword(password), 'user');
  const user = getUserById.get(info.lastInsertRowid);
  createAuthSession(res, user.id);
  return res.status(201).json({ user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'email and password are required' });
  }
  const user = getUserByEmail.get(email.trim().toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  createAuthSession(res, user.id);
  return res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  destroyAuthSession(req, res);
  return res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

// Profile with the user's own practice stats.
router.get('/profile', requireAuth, (req, res) => {
  const user = getUserById.get(req.user.id);
  if (!user) {
    return res.status(404).json({ error: 'Account not found' });
  }
  const sessionCount = countUserSessions.get(user.id).count;
  const stats = countUserAnswers.get(user.id);
  return res.json({
    user: publicUser(user),
    createdAt: user.created_at,
    stats: {
      sessions: sessionCount,
      answered: stats.count,
      avgScores: {
        technical_accuracy: stats.avg_technical == null ? null : Math.round(stats.avg_technical * 10) / 10,
        structure: stats.avg_structure == null ? null : Math.round(stats.avg_structure * 10) / 10,
        clarity: stats.avg_clarity == null ? null : Math.round(stats.avg_clarity * 10) / 10,
      },
    },
  });
});

router.put('/profile', requireAuth, (req, res) => {
  const { name } = req.body || {};
  if (typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: 'name is required' });
  }
  updateUserName.run(name.trim(), req.user.id);
  return res.json({ user: { ...req.user, name: name.trim() } });
});

router.put('/profile/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'currentPassword and newPassword (min 8 chars) are required' });
  }
  const user = getUserById.get(req.user.id);
  if (!verifyPassword(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }
  updateUserPassword.run(hashPassword(newPassword), user.id);
  return res.json({ ok: true });
});

module.exports = router;
