// Run with: node --test tests/
const test = require("node:test");
const assert = require("node:assert");
const express = require("express");
const request = require("supertest");
const { isValid } = require("../agents/gapAnalyst");
const createGapAnalysisRouter = require("../routes/gapAnalysis");

const LONG = "x".repeat(40);
const good = {
  matchScore: 72.4,
  matchedSkills: ["Swift", "Core Data"],
  missingSkills: ["Firebase"],
  focusTopics: ["Firebase basics", "Combine"],
};

function appWith(glmJson) {
  const app = express();
  app.use(express.json());
  app.use("/api/gap-analysis", createGapAnalysisRouter({ glmJson }));
  return app;
}

test("isValid accepts a well-formed result and rejects bad ones", () => {
  assert.strictEqual(isValid(good), true);
  assert.strictEqual(isValid({ ...good, matchScore: 140 }), false);
  assert.strictEqual(isValid({ ...good, matchedSkills: "Swift" }), false);
  assert.strictEqual(isValid(null), false);
});

test("400 when jd or cv is missing or too short", async () => {
  const app = appWith(async () => good);
  const res = await request(app).post("/api/gap-analysis").send({ jd: "short", cv: LONG });
  assert.strictEqual(res.status, 400);
});

test("200 with a rounded score and trimmed topics", async () => {
  const app = appWith(async () => ({ ...good, focusTopics: ["a", "b", "c", "d", "e", "f", "g"] }));
  const res = await request(app).post("/api/gap-analysis").send({ jd: LONG, cv: LONG });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.matchScore, 72);
  assert.strictEqual(res.body.focusTopics.length, 6);
});

test("502 when the model returns unusable JSON", async () => {
  const err = Object.assign(new Error("Model returned invalid JSON"), { status: 502 });
  const app = appWith(async () => { throw err; });
  const res = await request(app).post("/api/gap-analysis").send({ jd: LONG, cv: LONG });
  assert.strictEqual(res.status, 502);
});

test("503 when Z.ai reports quota or rate limit (429)", async () => {
  const err = Object.assign(new Error("quota"), { status: 429 });
  const app = appWith(async () => { throw err; });
  const res = await request(app).post("/api/gap-analysis").send({ jd: LONG, cv: LONG });
  assert.strictEqual(res.status, 503);
});
