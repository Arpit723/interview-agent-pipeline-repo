# AGENTS.md — Operating Manual

You are working on **Interview Prep Coach**: a Node.js/Express + SQLite + vanilla-JS
web app where LLM agents turn a pasted job description into a personalized mock
interview (generate → evaluate/coach → remember weak spots), plus a CV↔JD gap
analysis. One line of product context is enough; the full story lives in
[README.md](README.md) — read it if you need feature or architecture detail.

## Session lifecycle (follow every session)

**Start:**
1. `bash init.sh` — environment health check + offline test suite (must pass before you work).
2. Read the **tail** of [PROGRESS.md](PROGRESS.md) (last 3 entries) — that is where the last session stopped.
3. Read [feature_list.json](feature_list.json) — the machine-readable scope. Pick **exactly one** `planned` feature, set it `in_progress`.
4. `git log --oneline -5` — know what the last commits changed.

**During:**
- One feature at a time. Do not refactor beyond the feature's edge, do not fix
  unrelated bugs you notice — add them to `feature_list.json` as `planned` instead.
- Prefer editing existing files over creating new ones.
- Never commit secrets; `.env` is gitignored and must stay that way.

**End (commit only when all true):**
1. `npm test` passes (offline harness — zero API cost, this is the definition of done).
2. New/changed endpoints verified with curl; changed prompts additionally with
   `npm run smoke <agent>` (costs real API calls — only when prompts changed).
3. `PROGRESS.md` updated: date, what changed, how it was verified, known leftovers.
4. `feature_list.json` status updated honestly (`done` / back to `planned` if not finished).
5. Commit message describes the *why*, not just the what.

## Commands

| Command | Use |
|---|---|
| `npm start` | Run the app on :3000 (prestart kills stale :3000 processes) |
| `npm test` | Offline harness — validators + architecture rules. **Always run before claiming done.** |
| `npm run smoke [agent]` | Live agent shape checks against the real GLM API (costs money) |
| `npm run dev` | Server with watch-restart |
| `bash init.sh` | Health check (deps, DB binding, .env presence, tests, stale port) |

## Architecture map (where things live)

- `server.js` — Express bootstrap; mounts `/api/auth`, `/api/admin`, `/api/gap-analysis`, `/api`.
- `routes/api.js` — practice pipeline. Every route requires login (`requireAuth`).
- `routes/auth.js`, `routes/admin.js`, `lib/auth.js`, `lib/passwords.js` — cookie sessions (HttpOnly, 7d) + scrypt hashing.
- `agents/` — one LLM call each: `interviewerAgent` (JD→5 questions), `evaluatorAgent`
  (answer→scores+weak areas+feedback+model answer; coach is merged into it — do NOT
  split them back apart, see DECISIONS.md), `memoryAgent` (progress summary), `gapAnalyst`.
- `agents/glmClient.js` and `llm/glm.js` — the only files allowed to talk to api.z.ai
  (enforced by the offline harness). Known debt: two clients exist; unifying them is a
  planned feature, don't add a third.
- `db/` — SQLite (WAL). `init.js` applies `schema.sql` + additive migrations + seeds the
  default admin. Migrations are idempotent `ALTER`s guarded by `pragma('table_info')`.
- `public/` — vanilla JS pages: `index.html` (practice), `history.html`, `profile.html`, `auth.html`.
- `tests/offline.js` — the harness. Extend it when you add an architectural invariant.

## Invariants (breaking any of these fails `npm test` or review)

1. **Only LLM client files may reference `api.z.ai`.**
2. **Every agent system prompt demands raw JSON output** — no prose, no fences.
3. **Every fetch to the LLM has a timeout** (`ZAI_TIMEOUT_MS`, default 45s).
4. **LLM output is validated before persistence** — never trust shape or types.
5. **Auth/quota errors fail fast** — never retry a 401 or 429 blind; parse failures retry once with a stricter instruction.
6. **Env vars are named `ZAI_*`** (not `Z_AI_*`) — a rename once caused silent `Bearer undefined`.
7. **Endpoints are scoped per user** — a user row without an owner check is a security bug.

## Gotchas (learned the hard way — don't relearn them)

- **better-sqlite3 native binding**: after a Node version change, `require` fails with
  "Could not locate the bindings file" → `npm rebuild better-sqlite3`.
- **Stale server on :3000**: a leftover `node server.js` process serves OLD code and
  blocks new starts (`EADDRINUSE`). `npm start` kills it; plain `node server.js` does not.
- **Expired Z.ai key**: every LLM call returns `401 …身份验证失败` and routes surface a
  502 with a "check ZAI_API_KEY" message. Auth/DB features still work — don't misdiagnose.
- **`.kilo/`** is tool-generated junk (incl. a duplicate repo worktree) — never commit, never edit.
- **Never print or echo `.env` values** — inspect shapes (length/prefix) only if a key looks wrong.
- **Endpoint notes**: profile routes live under `/api/auth/profile*`; history is pure DB;
  progress is LLM-on-cache-miss only.

## Decisions

Do not re-litigate settled choices (SQLite, cookie sessions, scrypt, merged
evaluator+coach, vanilla JS, seeded admin). Context for each is in
[DECISIONS.md](DECISIONS.md) — read it before proposing architecture changes.
