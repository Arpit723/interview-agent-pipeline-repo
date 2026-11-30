-- schema.sql
-- Applied by db/init.js on every start (CREATE TABLE IF NOT EXISTS is
-- idempotent). Matches SRS Section 8, extended with question persistence,
-- the per-user progress-summary cache, and users/auth.

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_description TEXT NOT NULL,
  user_id INTEGER,             -- owner; NULL only for rows created before logins existed
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- The 5 questions generated for a session are persisted here so a session's
-- questions survive a page refresh even if the user never answers them.
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  question_type TEXT NOT NULL,
  question TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE TABLE IF NOT EXISTS qa_pairs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  question_id INTEGER,             -- set for all new answers; NULL on rows created before this column existed
  question TEXT NOT NULL,
  question_type TEXT,
  answer TEXT,
  score_technical INTEGER,
  score_structure INTEGER,
  score_clarity INTEGER,
  weak_areas TEXT,     -- JSON array stored as string
  feedback TEXT,       -- JSON array stored as string
  model_answer TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(id),
  FOREIGN KEY (question_id) REFERENCES questions(id)
);

-- Per-user cache for the memory agent's cross-session summary, so
-- GET /progress only calls the LLM when that user's answer count changed.
CREATE TABLE IF NOT EXISTS progress_cache (
  user_id INTEGER PRIMARY KEY,
  summary TEXT NOT NULL,       -- JSON object returned by the memory agent
  qa_count INTEGER NOT NULL,   -- user's qa_pairs row count when the summary was computed
  computed_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Accounts. Roles: 'admin' (manages users, sees all sessions) | 'user'.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,  -- scrypt:<salt>:<hash> (see lib/passwords.js)
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Server-side login sessions; the browser only holds the opaque token.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
