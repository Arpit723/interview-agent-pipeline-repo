// interviewerAgent.js
const { callGLM } = require('./glmClient');
const { requireObject, AgentOutputError } = require('./output-utils');

const QUESTION_TYPES = ['technical', 'behavioral', 'system_design'];

const SYSTEM_PROMPT = `You are a technical interviewer preparing candidates for software engineering roles.

Given a job description, generate exactly 5 interview questions that:
- Cover a mix of technical depth, system design, and behavioral (STAR-style) questions
- Are directly relevant to the technologies/skills mentioned in the JD
- Increase in difficulty from Q1 to Q5

Output ONLY valid JSON in this exact format, no other text:
{
  "questions": [
    {"id": 1, "type": "technical|behavioral|system_design", "question": "..."}
  ]
}`;

/**
 * Coerces unknown types to 'technical', drops empty questions, and rejects
 * output with no usable questions. Exported for offline tests.
 */
function normalizeQuestions(result) {
  const raw = requireObject(result);
  const list = Array.isArray(raw.questions) ? raw.questions : [];
  const questions = list
    .map((q) => ({
      type: q && QUESTION_TYPES.includes(q.type) ? q.type : 'technical',
      question: typeof (q && q.question) === 'string' ? q.question.trim() : '',
    }))
    .filter((q) => q.question);
  if (questions.length === 0) {
    throw new AgentOutputError('questions is missing, empty, or has no usable entries');
  }
  return { questions };
}

/**
 * @param {string} jobDescription
 * @returns {Promise<{questions: Array<{type: string, question: string}>}>}
 */
async function generateQuestions(jobDescription) {
  const result = await callGLM(SYSTEM_PROMPT, jobDescription, { maxTokens: 1200, tag: 'interviewer' });
  return normalizeQuestions(result);
}

module.exports = { generateQuestions, normalizeQuestions };
