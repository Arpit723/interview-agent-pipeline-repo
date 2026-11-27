# Interview Prep Coach: API contract (v1)

Base URL (local): `http://localhost:3000`
All requests and responses are JSON. Errors always look like `{ "error": "message" }`.

> The four existing endpoints below are the TARGET contract the iOS app will follow.
> Compare each one with what your routes return today. If the code differs, change this
> document to match the code (do not break the web UI), then tell the iOS client to follow the document.

## POST /api/questions
Generate interview questions for a role.

Request:
```json
{ "jd": "Senior iOS Developer. Swift, SwiftUI, Combine...", "cv": "optional CV text", "persona": "friendly", "count": 5 }
```
`persona`: `friendly` | `strict` | `technical`. `count`: 1 to 10.

Response `200`:
```json
{
  "sessionId": 12,
  "questions": [
    { "id": 1, "text": "Explain a retain cycle and how you avoid one.", "category": "Swift", "difficulty": "medium" }
  ]
}
```

## POST /api/evaluate
Score one answer.

Request:
```json
{ "sessionId": 12, "questionId": 1, "question": "Explain a retain cycle...", "answer": "A retain cycle happens when..." }
```

Response `200`:
```json
{
  "score": 7,
  "strengths": ["Clear definition", "Mentioned weak self"],
  "gaps": ["No example of unowned vs weak"],
  "improvedAnswer": "A stronger answer would...",
  "tags": ["ARC", "memory"]
}
```
`score` is a number from 0 to 10.

## POST /api/coach
Get coaching after an evaluation.

Request:
```json
{ "sessionId": 12, "questionId": 1, "answer": "A retain cycle happens when...", "evaluation": { "score": 7, "gaps": ["No example..."] } }
```

Response `200`:
```json
{ "tips": ["Open with the one-sentence definition", "Add a closure example"], "practicePrompt": "Now explain weak vs unowned in 30 seconds." }
```

## GET /api/history?limit=20
Past sessions and weak spots (from the memory agent).

Response `200`:
```json
{
  "sessions": [ { "id": 12, "createdAt": "2026-11-26T10:30:00Z", "role": "Senior iOS Developer", "avgScore": 6.8, "qaCount": 5 } ],
  "weakSpots": [ { "topic": "Concurrency", "avgScore": 4.5, "count": 3 } ]
}
```

## POST /api/gap-analysis  (new)
Compare a job description with a CV.

Request:
```json
{ "jd": "at least 30 characters", "cv": "at least 30 characters" }
```
Both fields are required strings, 30 to 20000 characters.

Response `200`:
```json
{
  "matchScore": 72,
  "matchedSkills": ["Swift", "Core Data"],
  "missingSkills": ["Firebase"],
  "focusTopics": ["Firebase basics", "Combine"]
}
```

Errors:

| Status | When |
|---|---|
| 400 | `jd` or `cv` missing, not a string, too short or too long |
| 502 | The model returned unusable JSON twice |
| 503 | Z.ai quota or rate limit (upstream 429, for example error 1113) |
| 504 | Z.ai timed out |
