// init.js
// Opens (or creates) interview_coach.db, applies schema.sql on every start
// (CREATE TABLE IF NOT EXISTS is idempotent), migrates older database files
// forward, and seeds the default admin account. better-sqlite3 is
// synchronous - simplest option for a single-process local app.

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { hashPassword } = require('../lib/passwords');

const DB_PATH = path.join(__dirname, 'interview_coach.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
db.exec(schema);

// Migration for databases created before generated questions were persisted:
// qa_pairs gains a question_id column (NULL for pre-existing rows).
const qaColumns = db.pragma('table_info(qa_pairs)');
if (!qaColumns.some((col) => col.name === 'question_id')) {
  db.exec('ALTER TABLE qa_pairs ADD COLUMN question_id INTEGER REFERENCES questions(id)');
}

// One answered row per question - this index backs the
// ON CONFLICT(question_id) upsert in routes/api.js.
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_pairs_question_id ON qa_pairs(question_id)');

// Migration for logins: existing interview sessions gain an owner column
// (NULL = created before accounts existed; only admins can see those).
const sessionColumns = db.pragma('table_info(sessions)');
if (!sessionColumns.some((col) => col.name === 'user_id')) {
  db.exec('ALTER TABLE sessions ADD COLUMN user_id INTEGER REFERENCES users(id)');
}
db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)');

// Migration: progress_cache was a single global row; it is now per user.
// The cache is disposable by design, so an old-shape table gets dropped and
// recreated with the new shape (which schema.sql already creates fresh).
const cacheColumns = db.pragma('table_info(progress_cache)');
const hasNewCacheShape = cacheColumns.some((col) => col.name === 'user_id');
if (cacheColumns.length > 0 && !hasNewCacheShape) {
  db.exec('DROP TABLE progress_cache');
  db.exec(`CREATE TABLE IF NOT EXISTS progress_cache (
    user_id INTEGER PRIMARY KEY,
    summary TEXT NOT NULL,
    qa_count INTEGER NOT NULL,
    computed_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);
}

// Seed the default admin once, so a fresh clone has a way in. Change the
// password from the Profile page after first login.
const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
if (adminCount === 0) {
  db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)').run(
    'admin@interviewcoach.local',
    'Admin',
    hashPassword('Admin@12345'),
    'admin'
  );
  console.log('Seeded default admin: admin@interviewcoach.local / Admin@12345 (change it in Profile)');
}

module.exports = db;
