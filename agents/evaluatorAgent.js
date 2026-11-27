// evaluatorAgent.js
// Evaluates AND coaches in a single LLM call (formerly two agents: evaluator
// + coach). Merged to halve the per-answer wait; output still carries every
// field both FR4 (scores/weak_areas) and FR5 (feedback/model_answer) need.
// The returned object is validated + normalized before it leaves this module,
// so callers can rely on the contract: scores are integers 0-10, weak_areas /
// feedback are non-empty string arrays, model_answer is a non-empty string.
const { callGLM } = require('./glmClient');
const { requireObject, clampScore, requireArray } = require('./output-utils');

const SYSTEM_PROMPT = `You are a strict but fair technical interview evaluator and coach in one.

Given a question and the candidate's answer:
1. Score the answer (integers 0-10) on:
   - technical_accuracy: is the content correct?
   - structure: does it follow a clear structure (e.g. STAR for behavioral, problem->approach->tradeoffs for technical)?
   - clarity: is it concise and well-communicated?
2. Identify 1-3 specific weak_areas (short tags, e.g. "vague on tradeoffs", "no concrete example").
3. Give 2-3 specific, actionable feedback points - each under 2 sentences.
4. Write a model_answer for the same question - strong but concise, under 120 words, realistic spoken style (not a textbook essay).

Score honestly using the full 0-10 range. The zeros in the format below are placeholders - never return them for a real answer.

Output ONLY valid JSON, no other text:
{
  "scores": {"technical_accuracy": 0, "structure": 0, "clarity": 0},
  "weak_areas": ["..."],
  "feedback": ["...", "..."],
  "model_answer": "..."
}`;

/**
 * Coerces safe drift (out-of-range scores, non-string items) and rejects
 * unusable output with a classified error. Exported for offline tests.
 */
function normalizeEvaluation(result) {
  const raw = requireObject(result);
  const rawScores = raw.scores && typeof raw.scores === 'object' ? raw.scores : {};
  const scores = {
    technical_accuracy: clampScore(rawScores.technical_accuracy, 'scores.technical_accuracy'),
    structure: clampScore(rawScores.structure, 'scores.structure'),
    clarity: clampScore(rawScores.clarity, 'scores.clarity'),
  };
  return {
    scores,
    weak_areas: requireArray(raw.weak_areas, 5, 'weak_areas'),
    feedback: requireArray(raw.feedback, 4, 'feedback'),
    model_answer: requireArray([raw.model_answer], 1, 'model_answer')[0],
  };
}

/**
 * @param {string} question
 * @param {string} answer
 * @returns {Promise<{scores: object, weak_areas: string[], feedback: string[], model_answer: string}>}
 */
async function evaluateAnswer(question, answer) {
  const userMessage = `Question: ${question}\n\nCandidate's Answer: ${answer}`;
  return normalizeEvaluation(
    await callGLM(SYSTEM_PROMPT, userMessage, { maxTokens: 1000, tag: 'evaluator' })
  );
}

module.exports = { evaluateAnswer, normalizeEvaluation };
