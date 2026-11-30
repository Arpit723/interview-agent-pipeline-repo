# Interview Prep 🎯

**Paste a job description → get a personalized AI mock interview → get scored, coached, and remembered.**

> **AI agents / contributors:** start with [AGENTS.md](AGENTS.md) — the operating manual (session lifecycle, commands, invariants, gotchas). Run `bash init.sh` before working. Scope lives in [feature_list.json](feature_list.json), session history in [PROGRESS.md](PROGRESS.md), settled architecture in [DECISIONS.md](DECISIONS.md).

[**Interview Prep**](https://github.com/Arpit723/interview-agent-pipeline-repo) is a multi-agent web app built with Node.js/Express, the GLM API (Z.ai), and SQLite. Four specialized LLM agents work as a pipeline: an **interviewer** generates questions from a real job description, an **evaluator + coach** scores your answer and tells you how to improve, a **memory agent** tracks your weak spots across sessions, and a **gap analyst** compares your CV against a target JD before you even apply.

## Screenshots

**1 — Paste a real job description** (the interviewer agent generates 5 tailored questions)

![Paste a job description](docs/screenshots/01-job-description.png)

**2 — Answer by voice or keyboard**

![Generated question with mic input](docs/screenshots/03-speak-answer.png)

**3 — Instant scored feedback: 3 scores, weak-area tags, coach notes, and a model answer**

![Scored feedback with model answer](docs/screenshots/05-feedback.png)

**4 — Cross-session memory: recurring weak areas, trend, and a recommendation**

![Session history and progress analysis](docs/screenshots/06-progress.png)

## Features

- **JD → personalized interview loop** — questions reference the actual stack and domain from the pasted job description (e.g. *"MVVM + Combine for an airline booking flow"* for an iOS role).
- **Structured scoring** — Technical Accuracy / Structure / Clarity (0–10), weak-area tags, bullet coach feedback, and a model answer for every response.
- **Voice input** — dictate answers with the Web Speech API, the way you'd actually talk in an interview.
- **Session history** — every question, answer, score, and feedback is persisted in SQLite; nothing is lost on refresh.
- **Accounts & role-based access** — signup/login with cookie sessions (HttpOnly, scrypt-hashed passwords, no extra deps). Regular **users** see only their own practice data; **admins** see everyone's sessions (tagged with the owner's email) and manage accounts from a dedicated panel.
- **Progress analysis on demand** — recurring weak areas + trend + recommendation, cached and recomputed only when the answer count changes (no wasted API calls).
- **CV ↔ JD gap analysis** — paste your CV and a target JD to get your top missing skills before practicing.
- **Fail loudly, not vaguely** — LLM failures surface as actionable messages (auth / quota / timeout / bad JSON) instead of a generic 500.

## Tech stack

| Layer | Choice |
|---|---|
| Backend | Node.js, Express |
| LLM | GLM via Z.ai API (OpenAI-compatible `/chat/completions`, JSON mode) |
| Database | SQLite (better-sqlite3, WAL mode) |
| Frontend | Vanilla JS + HTML (no framework, zero build step) |
| Testing | Offline harness (`npm test`, zero API cost) + live smoke checks |

## Architecture

```
public/index.html + history.html   vanilla JS frontend (no framework)
        │
routes/api.js                      Express: validation, persistence, caching
routes/auth.js                     signup · login · logout · profile · password
routes/admin.js                    admin-only user management
routes/gapAnalysis.js              CV ↔ JD gap analysis
lib/auth.js + lib/passwords.js     cookie sessions + scrypt hashing
        │
agents/                            one LLM call each, JSON in/out
  interviewerAgent                 JD → 5 questions
  evaluatorAgent                   answer → scores + weak areas + feedback
  |                                + model answer (evaluator + coach merged
  |                                into ONE call for latency)
  memoryAgent                      all answers → cross-session progress summary
  gapAnalyst                       JD + CV → missing skills (strict JSON)
  glmClient                        THE only file that talks to api.z.ai:
  |                                fence-strip, JSON parse, timeout, classified
  |                                errors, one informed retry, call logging
  llm/glm.js                       JSON-mode helper (shared .env config)
  output-utils                     shared output validation/normalization
        │
db/  better-sqlite3 (WAL)          sessions · questions · qa_pairs · progress_cache
```

### Engineering decisions worth calling out

- **One call instead of two.** Evaluation and coaching were separate LLM calls; merging them halved the wait for feedback while keeping the same output contract.
- **LLM output is never trusted.** Every agent response passes through validators that coerce safe drift (e.g. `"8"` → `8`) and reject garbage with typed errors — so a malformed model reply can't corrupt the DB.
- **Architecture enforced by tests, not hope.** `npm test` runs an offline harness (validators + executable rules: *only the LLM client files may reference the API host*, *every prompt demands raw JSON*, *fetch always has a timeout*) — 10 checks, zero API cost.
- **Informed retries only.** Transient and parse failures retry once; auth and quota errors fail fast so a dead key never double-spends.
- **Cheap reads.** `/api/history` is pure SQLite; `/api/progress` recomputes only when the number of answers changed.

## API

| Endpoint | What it does | LLM? |
|---|---|---|
| `POST /api/auth/signup` / `login` / `logout` | account + cookie session | — |
| `GET/PUT /api/auth/profile`, `PUT /api/auth/profile/password` | profile info, rename, password change | — |
| `GET /api/admin/users`, `DELETE /api/admin/users/:id` | admin-only user management | — |
| `POST /api/questions` | JD → 5 personalized questions | ✅ |
| `POST /api/evaluate` | answer → scores + weak areas + coach feedback + model answer | ✅ |
| `GET /api/history` | your sessions (all sessions for admins) with scores and feedback | — pure DB |
| `GET /api/progress` | recurring weak areas, trend, recommendation (cached, per user) | ✅ on cache miss |
| `POST /api/gap-analysis` | JD + CV → top missing skills | ✅ |

## Run locally

```bash
git clone https://github.com/Arpit723/interview-agent-pipeline-repo
cd interview-agent-pipeline-repo
npm install

# create .env (gitignored) with your Z.ai key:
#   ZAI_API_KEY=<your key>
#   ZAI_BASE_URL=https://api.z.ai/api/paas/v4
#   ZAI_MODEL=glm-4.6

npm start        # serves on http://localhost:3000
npm test         # offline harness - validators + architecture rules (no API cost)
npm run smoke    # LIVE agent shape checks - costs real API calls
```

<details>
<summary>Full configuration reference</summary>

| Var | Meaning |
|---|---|
| `ZAI_API_KEY` | Z.ai key — format is `id.secret` (two segments joined by a dot; copying only the first half fails with "token expired or incorrect") |
| `ZAI_BASE_URL` | `https://api.z.ai/api/paas/v4` (standard API) or `https://api.z.ai/api/coding/paas/v4` (Coding Plan) |
| `ZAI_MODEL` | `glm-4.6` (paid plan) or `glm-4.5-flash` (free tier, works with zero balance) |
| `ZAI_THINKING` | set to `disabled` for glm-4.5-flash — it is a reasoning model and otherwise returns empty content |
| `ZAI_TIMEOUT_MS` | per-request fetch timeout (default 45000) |

</details>

## Roadmap

- [ ] **SwiftUI iOS client** on the same 4-endpoint API (spec written, in progress)
- [ ] SSE streaming so feedback renders token-by-token instead of after the full call
- [ ] Per-agent model override (cheap model for questions, strong model for evaluation)

## Known limitations (accepted for the sprint)

- Localhost only; sessions are not encrypted in transit (no TLS).
- No response streaming — answers render after the full LLM call completes.
- `db/interview_coach.db` + WAL files are still tracked in git (should not be).
- `npm run smoke` hits the real API and costs money.

### Default admin

The first boot seeds `admin@interviewcoach.local` / `Admin@12345` so a fresh clone has a way in — change the password from the Profile page immediately.
