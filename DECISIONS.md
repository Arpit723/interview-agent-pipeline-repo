# DECISIONS.md — Architecture Decision Record

Lightweight ADR log: one entry per settled decision. Format: **Context → Decision
→ Consequence**. Agents read this before proposing architecture changes — if a
change contradicts an entry here, the entry wins unless the user explicitly
reverses it (then append a superseded note; do not delete history).

---

### D1 — SQLite (better-sqlite3, WAL) over a client-server DB — 2026-11-15
**Context:** Single-process local app, 7-day sprint, no concurrent writers.
**Decision:** SQLite with better-sqlite3's synchronous API; WAL mode; FK pragma on.
**Consequence:** Zero infra, trivial backups, but the native binding must be rebuilt
on Node upgrades (`npm rebuild better-sqlite3`). Migration path if this ever goes
multi-process: keep SQL, move to Postgres — routes already use prepared statements.

### D2 — Vanilla JS multipage frontend, no framework, no build step — 2026-11-18
**Context:** 4 screens, one developer, learning goal is LLM pipelines not frontend.
**Decision:** Plain HTML + inline JS/CSS served by express.static.
**Consequence:** Zero build tooling to maintain; cost is manual repetition of nav/CSS
across pages (acceptable at 4 pages). Revisit only if pages exceed ~6 or state sharing
between pages gets complex.

### D3 — Persist generated questions + idempotent answers via question_id — 2026-11-16
**Context:** Refreshing mid-interview lost the session; client retries duplicated
qa_pairs and poisoned the memory agent's trend analysis.
**Decision:** `questions` table; `qa_pairs.question_id` with a UNIQUE index and an
`ON CONFLICT DO UPDATE` upsert; /api/evaluate keyed by questionId, not free text.
**Consequence:** Re-answering a question overwrites the previous answer/scores —
intentional (redo a weak question), but the UI does not yet say so. Retry safety is
guaranteed server-side, independent of client behavior.

### D4 — Progress analysis is explicit and cached, never on page load — 2026-11-16
**Context:** GET /history re-ran a paid LLM call on every page load.
**Decision:** /history is pure DB; /progress runs the memory agent only on demand,
caching per user until that user's input changes.
**Consequence:** See D11 — the current cache key (answer count) is known-stale on
re-answers; F19 in feature_list.json fixes it with a content hash.

### D5 — Evaluator and coach merged into ONE LLM call — 2026-11-25
**Context:** Answer submission chained two sequential LLM calls (~2× latency), the
second depending on the first.
**Decision:** One call returns {scores, weak_areas, feedback, model_answer};
coachAgent.js deleted; /api/coach route removed; max_tokens caps per agent
(interviewer 1200, evaluator 1000, memory 500).
**Consequence:** Halved feedback latency; prompt is longer but cheaper than two calls.
`npm test` has a rule enforcing that coachAgent stays merged — do not split it back.

### D6 — LLM failures are classified and fail fast — 2026-11-25/26
**Context:** A generic 500 hid dead keys and empty quota; blind retries double-spent.
**Decision:** Typed error codes (auth/quota/timeout/bad-request/parse) mapped to
actionable user messages; auth and quota never retry; parse failures retry once with
a stricter instruction; every fetch has a timeout (ZAI_TIMEOUT_MS, default 45s).
**Consequence:** Users see "check ZAI_API_KEY" instead of "Failed to generate
questions". New LLM error types must be added to the classification map.

### D7 — Verification is an offline harness with architecture rules — 2026-11-26
**Context:** Agent smoke tests cost real API money and prove only output shape.
**Decision:** `npm test` = offline validators + executable invariants (only LLM
clients reference api.z.ai; prompts demand raw JSON; fetch has timeout; coachAgent
stays merged; evaluator output validated before persistence). Live checks are a
separate `npm run smoke`.
**Consequence:** "Done" means npm test green — cheap enough to run every session.
New architectural invariants belong here as new rules, not as hope.

### D8 — One env namespace: ZAI_* — 2026-11-28
**Context:** llm/glm.js read Z_AI_API_KEY while .env defined ZAI_API_KEY →
`Authorization: Bearer undefined`, silent auth failures.
**Decision:** All config uses ZAI_API_KEY / ZAI_BASE_URL / ZAI_MODEL / ZAI_TIMEOUT_MS
/ ZAI_THINKING; both LLM clients share the names.
**Consequence:** Adding an env var requires updating both clients or, better,
finishing F17 (unify clients) first.

### D9 — Cookie sessions + scrypt, not JWT or bcrypt — 2026-11-30
**Context:** Needed multi-user auth without new native dependencies (better-sqlite3
build issues were a known pain) and with revocable login sessions.
**Decision:** Server-side auth_sessions table + opaque HttpOnly cookie (7d,
SameSite=Lax); passwords hashed with Node's built-in scrypt (timing-safe compare);
manual cookie parsing, no cookie-parser.
**Consequence:** Sessions are revocable server-side. Secure flag must be added when
deployed behind TLS (F22). SameSite=Lax is the CSRF posture — all mutations are
POST/PUT/DELETE, which Lax blocks cross-site; document before changing.

### D10 — Seeded bootstrap admin — 2026-11-30
**Context:** A fresh clone had no way to log in.
**Decision:** db/init.js seeds admin@interviewcoach.local / Admin@12345 once (only
when no admin exists); README + auth page instruct changing the password.
**Consequence:** Acceptable for a local/portfolio app; a production deployment must
replace this with an env-provided initial password (fold into F22).

### D11 — Known debts accepted deliberately — ongoing
Tracked as planned IDs in feature_list.json, not hidden: two LLM clients (F17),
unbounded memory-agent history (F18), count-only cache invalidation (D4/F19),
no rate limiting (F15), no input cap on /api/questions (F16), DB + .kilo/ tracked
in git (F26), no deployment (F22). Do not add new silent debts — list them here.

### D12 — Open: Z.ai endpoint + key ownership — unresolved
**Context:** .env points at the Coding-Plan endpoint; that plan's ToS is for coding
agents, not app backends; the separate pay-as-you-go endpoint is
https://api.z.ai/api/paas/v4. The key has also expired repeatedly.
**Decision:** OPEN — user must decide key/endpoint ownership and rotate the key.
**Consequence:** Until resolved, all LLM calls 401 and any live verification is
impossible; offline `npm test` is the only working gate.
