#!/usr/bin/env bash
# init.sh — environment health check for any agent (or human) starting a session.
# Verifies the toolchain, dependencies, DB binding, env presence, and runs the
# offline test suite. Passes only when the project is ready to work on.
#
# Usage:
#   bash init.sh          # verify only
#   bash init.sh --start  # verify, then start the server

set -u
FAIL=0

pass() { echo "  PASS  $1"; }
fail() { echo "  FAIL  $1"; FAIL=1; }
warn() { echo "  WARN  $1"; }

echo "== Interview Prep Coach — init =="

# 1. Node runtime
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$NODE_MAJOR" -ge 20 ]; then
    pass "node $(node -v)"
  else
    warn "node $(node -v) — this project was tested on Node 20+"
  fi
else
  fail "node not found in PATH"
fi

# 2. Dependencies
if [ -d node_modules ]; then
  pass "node_modules present"
else
  echo "  ...installing dependencies"
  npm install && pass "npm install" || fail "npm install"
fi

# 3. better-sqlite3 native binding (breaks silently on Node upgrades)
if node -e "require('better-sqlite3')" 2>/dev/null; then
  pass "better-sqlite3 native binding loads"
else
  fail "better-sqlite3 binding missing — run: npm rebuild better-sqlite3"
fi

# 4. Environment (check presence and shape only — never print values)
if [ -f .env ]; then
  pass ".env exists"
  if node -e "const t=require('dotenv').config().parsed||{};process.exit(t.ZAI_API_KEY&&t.ZAI_API_KEY.length>20?0:1)" 2>/dev/null; then
    pass "ZAI_API_KEY present"
  else
    warn "ZAI_API_KEY missing/short in .env — LLM endpoints will 401 (auth/DB features still work)"
  fi
else
  fail ".env missing — copy the template from README.md (ZAI_API_KEY, ZAI_BASE_URL, ZAI_MODEL)"
fi

# 5. Stale server on :3000 (serves old code, blocks npm start)
if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  STALE_PID=$(lsof -ti :3000 | head -1)
  warn "something is already listening on :3000 (pid $STALE_PID) — if it predates your edits it serves OLD code"
else
  pass "port 3000 free"
fi

# 6. Offline test suite — the real gate
echo "== running npm test (offline, no API cost) =="
if npm test >/tmp/init-tests.log 2>&1; then
  pass "npm test"
  tail -1 /tmp/init-tests.log | sed 's/^/        /'
else
  fail "npm test — see /tmp/init-tests.log"
  tail -20 /tmp/init-tests.log | sed 's/^/        /'
fi

echo "== init complete =="
if [ "$FAIL" -ne 0 ]; then
  echo "NOT ready to work — fix the FAIL lines above first."
  exit 1
fi
echo "Ready. Start command: npm start"

if [ "${1:-}" = "--start" ]; then
  npm start
fi
