# interview-agent-pipeline-repo

Turns a pasted job description into a personalized mock interview loop:
generate questions → evaluate + coach your answer (one LLM call) → remember
your weak spots across sessions. Built as a 7-day sprint project to learn
prompt chaining / structured output / multi-agent design.

## Architecture

```
public/index.html + history.html   vanilla JS frontend (no framework)
        │
routes/api.js                      Express: validation, persistence, caching
        │
agents/                            one LLM call each, JSON in/out
  interviewerAgent                 JD → 5 questions
  evaluatorAgent                   answer → scores + weak areas + feedback
  |                                + model answer (evaluator + coach merged
  |                                into ONE call for latency)
  memoryAgent                      all answers → cross-session progress summary
  glmClient                        THE only file that talks to api.z.ai:
  |                                fence-strip, JSON parse, timeout, classified
  |                                errors, one informed retry, call logging
  output-utils                     shared output validation/normalization
        │
db/  better-sqlite3 (WAL)          sessions · questions · qa_pairs · progress_cache
```

LLM is called by exactly three routes: `POST /api/questions`,
`POST /api/evaluate`, `GET /api/progress` (on-demand, cached by answer count).
`GET /api/history` is pure SQLite.

## Run

```bash
npm start        # kills port 3000, applies schema, serves on :3000
npm run dev      # same with --watch
npm test         # offline harness: validators + architecture rules (no API cost)
npm run smoke    # LIVE agent shape checks - costs real API calls
```

Verification commands (definition of done for any change):

```bash
npm test                          # must always pass
node --check <changed files>      # syntax
curl -s localhost:3000/health     # server up
# then exercise the changed flow via the UI or curl
```

## Configuration (.env, gitignored)

| Var | Meaning |
|---|---|
| `ZAI_API_KEY` | Z.ai key - format is `id.secret` (two segments joined by a dot; copying only the first half fails with "token expired or incorrect") |
| `ZAI_BASE_URL` | `https://api.z.ai/api/coding/paas/v4` (Coding Plan) or `https://api.z.ai/api/paas/v4` (standard API) |
| `ZAI_MODEL` | `glm-4.6` (paid plan) or `glm-4.5-flash` (free tier, works with zero balance) |
| `ZAI_THINKING` | set to `disabled` for glm-4.5-flash - it is a reasoning model and otherwise returns empty content |
| `ZAI_TIMEOUT_MS` | per-request fetch timeout (default 45000) |

Error taxonomy: LLM failures surface as actionable messages (auth / quota /
timeout / bad JSON) instead of a generic 500 - check the browser banner or
server log `[GLM]` lines for latency and token usage per call.

## Known limitations (accepted for the sprint)

- Single user, localhost only, no auth (explicitly out of scope).
- No response streaming - answers render after the full LLM call (~8-10s).
- `db/interview_coach.db` + WAL files are still tracked in git (should not be).
- `test-agents.js` (npm run smoke) hits the real API and costs money.
