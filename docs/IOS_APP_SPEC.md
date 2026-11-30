# iOS App Spec — Interview Prep Coach (SwiftUI)

Screen-wise specification for the native iOS client. Source of truth for the
API is this repo; the iOS app is a pure consumer. Per the completion plan
(Nov 27–29), the iOS app lives in a NEW repository — this document is the
handoff.

## 1. API contract (the only backend surface)

| Endpoint | Method | Request | Response | Notes |
|---|---|---|---|---|
| `/api/questions` | POST | `{ jobDescription: String }` | `{ sessionId, questions: [{ id, type, question }] }` | 5 questions, `type` ∈ technical / behavioral / system_design |
| `/api/evaluate` | POST | `{ questionId: Int, answer: String }` | `{ qaPairId, scores: { technical_accuracy, structure, clarity }, weak_areas: [String], feedback: [String], model_answer: String }` | ONE call (evaluator + coach merged); idempotent per questionId |
| `/api/history` | GET | — | `{ sessions: [{ sessionId, jobDescription, createdAt, questions: [{ id, position, type, question, answered, answer?, scores?, weak_areas?, feedback?, model_answer? }] }], progress: { summary?, computedAt, stale } }` | pure DB, fast; legacy rows have `id: null, position: null` |
| `/api/progress` | GET | — | `{ summary: { recurring_weak_areas, trend, recommendation }?, computedAt, cached, stale }` | LLM call when stale — can take ~10s |
| `/health` | GET | — | `{ status: "ok" }` | connectivity check |

Error contract (all failures return `{ "error": String }`):
- `400` validation (empty jobDescription / answer, bad questionId)
- `404` unknown questionId
- `502` classified LLM failure — the message is **actionable**, display it verbatim:
  auth failed → "check ZAI_API_KEY in .env and restart"; quota exhausted;
  timeout; malformed LLM output
- `500` fallback generic

Timing: evaluate is typically 5–35s (free-tier model, can throttle to ~30s+);
server-side fetch timeout is 45s per attempt with one retry → **worst case
~90s**. iOS client URL timeout must be ≥ 120s; UI must show a live
"Scoring…" state the whole time (no spinning-wheel dead ends).

## 2. Modules (SwiftUI architecture)

| Module | Contents |
|---|---|
| **Networking** | `APIClient` (base URL, JSON encode/decode, 120s timeout, error mapping to a `AppError.actionable` enum), `Endpoints` enum mirroring the table above |
| **Models** | Codable DTOs: `Question`, `EvaluateResponse`, `SessionHistory`, `ProgressSummary`; `QuestionType` enum with badge styling |
| **Features** | One folder per screen: `Setup`, `NewSession`, `Interview`, `Feedback`, `SessionSummary`, `Progress`, `History`, `Settings` — each `View` + `@Observable` `ViewModel` |
| **Speech** | `DictationService` wrapping `SFSpeechRecognizer` (continuous, interim results appended to the answer editor; en-US default, language selectable in Settings) |
| **Persistence** | `AppStorage` for server URL + speech language; `SwiftData` (or JSON file) for in-flight session draft so an app kill never loses typed answers |
| **Design system** | Score colors (≥7 green `#16A34A`, ≥4 amber `#D97706`, else red `#DC2626`), weak-area chips, type badges — matching the web app's visual language; full dark-mode support |

## 3. Screen inventory

### S1 — Server Setup / Connection
- **Purpose:** point the app at the API (no equivalent on web — iOS-only need).
- **Elements:** base URL field (default `http://localhost:3000`), "Test connection" button → `GET /health`, status label, "Start" enabled only after success.
- **States:** checking / connected / refused (with hint: Simulator uses localhost, real device needs the Mac's LAN IP, e.g. `http://192.168.x.x:3000`).
- **Navigation:** → Home. Stored in AppStorage; shown again only when health fails.

### S2 — Home / New Session
- **Purpose:** start an interview.
- **Elements:** job description editor (multi-line, paste-friendly), "Generate Questions" button, shortcut row into History and Progress.
- **API:** `POST /api/questions` on submit.
- **States:** loading (button spinner + "Generating questions…"), field-empty validation, error banner with Retry (502 messages verbatim).
- **Navigation:** → Interview (S3) on success.

### S3 — Interview (Question)
- **Elements:** "Question N of 5" counter, type badge, question text (large), answer editor, mic dictation button (recording state = red pulse), "Submit Answer".
- **API:** `POST /api/evaluate` with current `questionId`.
- **States:** idle → scoring (full-screen "Scoring your answer and preparing feedback…" with elapsed-seconds counter — this can legitimately run 30s+; never block the back button) → error banner + Retry; draft auto-saved continuously.
- **Navigation:** → Feedback (S4).

### S4 — Feedback
- **Elements:** three score rows (colored by band), weak-area chips, numbered feedback list, model answer card with "Copy" action, "Next Question" button.
- **API:** none (all data arrived with evaluate).
- **Navigation:** → next S3, or Session Summary (S5) after Q5.

### S5 — Session Summary
- **Elements:** recap cards (question, scores, weak-area chips) built from session-local state, "Analyze my progress" CTA, "Start New Session" (confirm + reset).
- **API:** none on render; Analyze deep-links to S6.
- **Note:** the web app keeps `sessionQaLog` in JS memory only — iOS should rebuild recap from local session state and keep it restorable.

### S6 — Progress
- **Elements:** recurring weak areas list, trend (improving/declining/flat with icon + color), recommendation card, "Last analyzed …" meta line, stale banner ("new answers since — refresh"), "Refresh Analysis" button.
- **API:** `GET /api/progress` (on demand — may take ~10s; separate loading state).
- **P1 extension:** score-trend chart via Swift Charts computed client-side from `GET /api/history` (the API has no chart endpoint; derive per-question score series).

### S7 — History
- **Elements:** session blocks (JD truncated to ~80 chars + createdAt), per-session Q&A cards: answered → answer quote, scores, chips, feedback, model answer; unanswered → "Not answered"; pre-questions-era rows (`id == null`) render without position number.
- **API:** `GET /api/history` on appear; pull-to-refresh (P1).
- **Navigation:** → S6 (progress card at top if a cached summary exists).

### S8 — Settings
- **Elements:** server URL (pre-filled from S1, editable), dictation language picker, timeout info, app/API version footer.
- **API:** `GET /health` on save.

**Global UI rules (every screen):** error banner pattern with a tappable Retry that re-fires the failed request verbatim (the web app's retry semantics); scoring/loading states never lock navigation; all `502` error strings shown as-is — they carry operator instructions.

## 4. Navigation map

```
S1 Setup ──▶ S2 Home ──▶ S3 Interview ──▶ S4 Feedback ─┬─▶ S3 (next)
   ▲            │                                       └─▶ S5 Summary ──▶ S2 (new session)
   │            ├──▶ S6 Progress ◀── (Analyze CTA from S5, card on S7)
   │            └──▶ S7 History
   └── re-shown on health failure (any screen)
S8 Settings reachable from S1/S2
```

## 5. Feature backlog

### P0 — MVP (parity with web, ship-blocking)
1. Server URL config + health check (S1, S8)
2. JD → 5 questions (S2)
3. Typed answer + submit + scoring state (S3)
4. Feedback render: scores / weak areas / feedback / model answer (S4)
5. 5-question flow + session summary (S3–S5)
6. Dictation via SFSpeechRecognizer (S3) — web used the Web Speech API; iOS parity
7. History (S7) incl. unanswered + legacy rows
8. Progress analysis on demand + stale indicator (S6)
9. Actionable error banners + retry everywhere
10. In-flight answer draft persistence (app-kill safe)
11. Info.plist: `NSAppTransportSecurity` exception for local HTTP, mic + speech usage strings

### P1 — native polish
1. Swift Charts score-trend view computed from history (S6)
2. Pull-to-refresh history; haptics on submit/score reveal
3. Dark mode + Dynamic Type audit
4. Copy/share feedback as text (share sheet)
5. Resume interrupted session from local draft
6. Keychain-free simple settings import/export (base URL QR handoff from Mac)

### P2 — needs backend work first (do not start without the web repo)
1. **Streaming scores/feedback** — requires SSE endpoint on the Express side (open gap); UI then renders results progressively
2. **Model selector in Settings** (free glm-4.5-flash vs paid glm-4.6) — requires per-agent model override in the API
3. Push reminders to practice — requires notifications infrastructure
4. Offline history cache + background sync — requires API versioning discipline
5. Auth / multi-device sync — explicitly out of sprint scope

## 6. Networking notes

- **Simulator:** `http://localhost:3000` works as-is. **Real device:** use the Mac's LAN IP (`http://<mac-ip>:3000`) — Express + CORS already allow it — or a Tailscale IP for reliability.
- **ATS:** plain-HTTP local origins need `NSAllowsLocalNetworking` (or a scoped exception) in Info.plist.
- **Timeouts:** `URLSession` request timeout 120s (server worst case ~90s); connect timeout short so a wrong base URL fails in seconds at S1.
- **Decoding:** evaluate is idempotent per `questionId`, so a client retry after a network error cannot create duplicate rows — safe to retry `POST /api/evaluate` on transport failure.
- Keep `questionId`-keyed identity: the iOS client never sends question *text* to `/evaluate` (the old web contract did — it changed once already; don't inherit it).
