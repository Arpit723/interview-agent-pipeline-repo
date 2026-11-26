// evaluatorAgent.js
// Evaluates AND coaches in a single LLM call (formerly two agents: evaluator
// + coach). Merged to halve the per-answer wait; output still carries every
// field both FR4 (scores/weak_areas) and FR5 (feedback/model_answer) need.
const { callGLM } = require('./glmClient');

const SYSTEM_PROMPT = `You are a strict but fair technical interview evaluator and coach in one.

Given a question and the candidate's answer:
1. Score the answer (integers 0-10) on:
   - technical_accuracy: is the content correct?
   - structure: does it follow a clear structure (e.g. STAR for behavioral, problem->approach->tradeoffs for technical)?
   - clarity: is it concise and well-communicated?
2. Identify 1-3 specific weak_areas (short tags, e.g. "vague on tradeoffs", "no concrete example").
3. Give 2-3 specific, actionable feedback points - each under 2 sentences.
4. Write a model_answer for the same question - strong but concise, under 120 words, realistic spoken style (not a textbook essay).

Output ONLY valid JSON, no other text:
{
  "scores": {"technical_accuracy": 0, "structure": 0, "clarity": 0},
  "weak_areas": ["..."],
  "feedback": ["...", "..."],
  "model_answer": "..."
}`;

/**
 * @param {string} question
 * @param {string} answer
 * @returns {Promise<{scores: object, weak_areas: string[], feedback: string[], model_answer: string}>}
 */
async function evaluateAnswer(question, answer) {
  const userMessage = `Question: ${question}\n\nCandidate's Answer: ${answer}`;
  return callGLM(SYSTEM_PROMPT, userMessage, { maxTokens: 1000 });
}

module.exports = { evaluateAnswer };
