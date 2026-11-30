# PROGRESS.md — Session Log

Append-only. Newest entry at the bottom. Each entry: date, what changed, how it
was verified, what to pick up next. Entries shorter than a paragraph are fine —
precision beats prose. Pre-harness history (2026-11-16 → 2026-11-29) is
backfilled from memory and git; later entries are written by the session that
did the work.

---

## 2026-11-16 — Data-model hardening (gap-analysis top-3)

Implemented: questions persisted in a `questions` table; evaluate made idempotent
(`question_id` unique index + `ON CONFLICT` upsert); history became pure DB; memory
agent moved to explicit GET /api/progress with a single-row cache + "Analyze my
progress" button; PRAGMA foreign_keys=ON; 404 checks for unknown question/qaPair.
Verified: live end-to-end on port 3456 (same qaPairId on double-submit, cache hit on
second progress call). Leftover: nothing from the top-3; contract change — /api/evaluate
now takes questionId, not sessionId+question text.

## 2026-11-25 — Latency: merge evaluator + coach

Merged the two per-answer LLM calls into one (evaluatorAgent returns scores, weak
areas, feedback, model answer); deleted coachAgent and /api/coach; glmClient gained
options.maxTokens with per-agent caps; frontend calls only /api/evaluate. Verified:
syntax checks, server boot, live evaluate. Incidents hit and resolved: stale server
on :3000 served old code (kill it; npm start auto-kills), expired ZAI_API_KEY → 401
身份验证失败 (user must rotate the key — STILL EXPIRED as of 2026-11-30).

## 2026-11-26 — Verification harness

Added tests/offline.js (`npm test`): output validators (normalizeEvaluation /
normalizeQuestions / normalizeSummary) + executable architecture rules (only LLM
clients reference api.z.ai; prompts demand raw JSON; fetch has timeout; coachAgent
stays merged; evaluator result validated before persistence). 10 checks, zero API
cost. Live smoke checks moved to `npm run smoke`.

## 2026-11-27 → 2026-11-29 — Web hardening + gap analyst

CV↔JD gap-analysis feature (routes/gapAnalysis.js, agents/gapAnalyst.js) with
30–20000 char validation; llm/glm.js JSON-mode helper; output-utils shared
validation; fetch timeout (AbortSignal, ZAI_TIMEOUT_MS, default 45s); classified
LLM errors surfacing actionable messages (auth/quota/timeout/bad JSON); portfolio
README + screenshots pushed. Bug found+fixed 2026-11-28, pushed 2026-11-30 as
f86b45c: llm/glm.js read `Z_AI_*` env names but .env defines `ZAI_*` → gap analysis
sent `Bearer undefined`; unified on ZAI_*. Open endpoint question: .env still points
at the Coding-Plan endpoint; the app arguably needs its own pay-as-you-go key.

## 2026-11-30 — Auth + role-based access

Implemented (user request: "login, sign up, profile, role based access with admin/user"):
users + auth_sessions tables; sessions.user_id migration (legacy rows admin-only);
per-user progress_cache (old global cache dropped — disposable); scrypt hashing
(lib/passwords.js, Node built-ins, no deps); HttpOnly cookie sessions 7d
(lib/auth.js, manual cookie parsing); /api/auth/{signup,login,logout,me,profile,
profile/password}; /api/admin/users list + cascade delete (self-delete and
admin-delete blocked); requireAuth on every /api route incl. gap-analysis; per-user
scoping with admin sees-all + ownerEmail tags. Frontend: auth.html, profile.html
(+admin panel), navbars with user chip/logout, 401→redirect. Seeded admin
admin@interviewcoach.local / Admin@12345 (README instructs changing it).
Verified: full curl flow on :3456 (401 gates, scoping, 403 cross-account evaluate,
admin CRUD, password change + re-login) and npm test 10/10. Bug found during verify:
profile routes live under /api/auth/* — frontend fixed to match.

## NEXT

Pick from feature_list.json. Recommended order (senior-review P0s first):
F15 rate limiting, F16 /questions input cap, F26 git hygiene (db/.kilo untracked),
then F17 unify LLM clients, F18 memory windowing, F19 cache hash invalidation.
Blocker for any live-LLM work: expired ZAI_API_KEY (user action).
