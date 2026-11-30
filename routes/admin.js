// admin.js
// Admin-only user management. Admins can list accounts and remove plain
// users (with all their practice data). Admins cannot delete themselves or
// other admins, so there is always at least one admin account left.

const express = require('express');
const router = express.Router();
const db = require('../db/init');
const { requireAuth, requireAdmin } = require('../lib/auth');

router.use(requireAuth, requireAdmin);

const getAllUsers = db.prepare(`
  SELECT u.id, u.name, u.email, u.role, u.created_at,
         (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS session_count
  FROM users u ORDER BY u.id
`);
const getUserById = db.prepare('SELECT * FROM users WHERE id = ?');
const deleteUsersQaPairs = db.prepare(`
  DELETE FROM qa_pairs WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)
`);
const deleteUsersQuestions = db.prepare(`
  DELETE FROM questions WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)
`);
const deleteUsersSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
const deleteUsersAuthSessions = db.prepare('DELETE FROM auth_sessions WHERE user_id = ?');
const deleteUsersProgressCache = db.prepare('DELETE FROM progress_cache WHERE user_id = ?');
const deleteUser = db.prepare('DELETE FROM users WHERE id = ?');

router.get('/users', (req, res) => {
  return res.json({ users: getAllUsers.all() });
});

router.delete('/users/:id', (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.status(400).json({ error: 'Invalid user id' });
  }
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account here' });
  }
  const target = getUserById.get(targetId);
  if (!target) {
    return res.status(404).json({ error: `No user found with id ${targetId}` });
  }
  if (target.role === 'admin') {
    return res.status(403).json({ error: 'Admin accounts cannot be deleted' });
  }
  db.transaction(() => {
    deleteUsersQaPairs.run(targetId);
    deleteUsersQuestions.run(targetId);
    deleteUsersSessions.run(targetId);
    deleteUsersAuthSessions.run(targetId);
    deleteUsersProgressCache.run(targetId);
    deleteUser.run(targetId);
  })();
  return res.json({ ok: true });
});

module.exports = router;
