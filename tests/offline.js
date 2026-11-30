// tests/offline.js
//
// Offline harness: verifies the pipeline's pure logic and its architectural
// invariants WITHOUT any network calls or API cost. `npm test` runs this.
// (Live model-output shape checks remain manual: `npm run smoke`.)
//
// Harness rules enforced here (see .kilocode/rules/project-conventions.md):
// - Agent output contracts: validators coerce safe drift and reject garbage.
// - All GLM traffic goes through agents/glmClient.js or the JSON helper
//   llm/glm.js - no other file talks to api.z.ai or calls fetch against the LLM.
// - Every agent prompt demands raw JSON output (callGLM's parser depends on it).
// - coachAgent stays merged into evaluatorAgent - no one re-requires it.
// - glmClient bounds its runtime (fetch timeout) instead of hanging forever.

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { normalizeEvaluation } = require('../agents/evaluatorAgent');
const { normalizeQuestions } = require('../agents/interviewerAgent');
const { normalizeSummary } = require('../agents/memoryAgent');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  PASS ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL ${name}`);
    console.log(`       ${err.message}`);
    failed++;
  }
}

const GOOD_EVAL = {
  scores: { technical_accuracy: 7.4, structure: 6, clarity: '8' },
  weak_areas: ['vague on tradeoffs'],
  feedback: ['Add a concrete example.', 'Explain next() explicitly.'],
  model_answer: 'Middleware functions run between request and response...',
};

check('normalizeEvaluation: accepts valid output, clamps and coerces scores', () => {
  const result = normalizeEvaluation(GOOD_EVAL);
  assert.deepStrictEqual(result.scores, { technical_accuracy: 7, structure: 6, clarity: 8 });
  assert.deepStrictEqual(result.weak_areas, ['vague on tradeoffs']);
  assert.strictEqual(result.model_answer.length > 0, true);
});

check('normalizeEvaluation: rejects missing scores / empty arrays', () => {
  assert.throws(() => normalizeEvaluation({ scores: {}, weak_areas: [], feedback: [], model_answer: 'x' }),
    /AGENT_OUTPUT_INVALID/);
  assert.throws(() => normalizeEvaluation({ ...GOOD_EVAL, model_answer: '' }),
    /AGENT_OUTPUT_INVALID/);
  assert.throws(() => normalizeEvaluation(null),
    /AGENT_OUTPUT_INVALID/);
});

check('normalizeEvaluation: rejects null/empty scores instead of coercing them to 0', () => {
  assert.throws(() => normalizeEvaluation({ ...GOOD_EVAL, scores: { technical_accuracy: null, structure: 6, clarity: 8 } }),
    /technical_accuracy is not numeric/);
  assert.throws(() => normalizeEvaluation({ ...GOOD_EVAL, scores: { technical_accuracy: '', structure: 6, clarity: 8 } }),
    /technical_accuracy is not numeric/);
  assert.throws(() => normalizeEvaluation({ ...GOOD_EVAL, scores: { technical_accuracy: 'good', structure: 6, clarity: 8 } }),
    /technical_accuracy is not numeric/);
});

check('normalizeQuestions: coerces unknown type, drops empty, rejects all-empty', () => {
  const result = normalizeQuestions({
    questions: [
      { id: 1, type: 'coding_challenge', question: 'What is middleware?' },
      { id: 2, type: 'behavioral', question: '  ' },
      { id: 3, question: 'Design a cache.' },
    ],
  });
  assert.strictEqual(result.questions.length, 2);
  assert.strictEqual(result.questions[0].type, 'technical');
  assert.strictEqual(result.questions[1].type, 'technical');
  assert.throws(() => normalizeQuestions({ questions: [] }), /AGENT_OUTPUT_INVALID/);
});

check('normalizeSummary: rejects unknown trend and empty recommendation', () => {
  const good = normalizeSummary({ recurring_weak_areas: ['retain cycles'], trend: 'improving', recommendation: 'Drill ARC.' });
  assert.deepStrictEqual(good.recurring_weak_areas, ['retain cycles']);
  assert.throws(() => normalizeSummary({ recurring_weak_areas: ['x'], trend: 'so-so', recommendation: 'r' }),
    /AGENT_OUTPUT_INVALID/);
  assert.throws(() => normalizeSummary({ recurring_weak_areas: ['x'], trend: 'flat', recommendation: '  ' }),
    /AGENT_OUTPUT_INVALID/);
});

// ---- Architectural rules as executable checks ---------------------------

const REPO_ROOT = path.join(__dirname, '..');
const SOURCE_FILES = [
  'server.js',
  'routes/api.js',
  'agents/glmClient.js',
  'agents/evaluatorAgent.js',
  'agents/interviewerAgent.js',
  'agents/memoryAgent.js',
  'agents/output-utils.js',
  'llm/glm.js',
  'agents/gapAnalyst.js',
  'db/init.js',
  'test-agents.js',
];

function readRepo(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

check('architecture: api.z.ai is referenced only inside the LLM clients', () => {
  const LLM_CLIENTS = ['agents/glmClient.js', 'llm/glm.js'];
  for (const file of SOURCE_FILES) {
    if (LLM_CLIENTS.includes(file)) continue;
    assert.strictEqual(
      readRepo(file).includes('api.z.ai'),
      false,
      `${file} references api.z.ai directly - route LLM calls through agents/glmClient.js or llm/glm.js`
    );
  }
});

check('architecture: every agent prompt demands raw JSON output', () => {
  for (const file of ['agents/evaluatorAgent.js', 'agents/interviewerAgent.js', 'agents/memoryAgent.js']) {
    assert.strictEqual(
      readRepo(file).includes('Output ONLY valid JSON'),
      true,
      `${file} is missing the "Output ONLY valid JSON" instruction callGLM's parser depends on`
    );
  }
});

check('architecture: coachAgent stays merged into evaluatorAgent', () => {
  assert.strictEqual(fs.existsSync(path.join(REPO_ROOT, 'agents/coachAgent.js')), false,
    'agents/coachAgent.js was deleted in the latency merge - do not recreate it');
  for (const file of SOURCE_FILES) {
    assert.strictEqual(readRepo(file).includes('coachAgent'), false,
      `${file} still references coachAgent`);
  }
});

check('architecture: glmClient bounds its runtime with a fetch timeout', () => {
  const client = readRepo('agents/glmClient.js');
  assert.strictEqual(client.includes('AbortSignal.timeout'), true,
    'glmClient must pass a fetch timeout (AbortSignal.timeout) so hung calls fail loudly');
});

check('architecture: evaluator result is validated before persistence', () => {
  assert.strictEqual(readRepo('agents/evaluatorAgent.js').includes('normalizeEvaluation'), true,
    'evaluatorAgent must normalize its output before callers persist it');
});

// ---- Summary ------------------------------------------------------------

console.log(`\n${passed} passed, ${failed} failed (offline - no API calls made)`);
process.exit(failed === 0 ? 0 : 1);
