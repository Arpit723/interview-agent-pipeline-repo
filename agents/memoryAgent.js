// memoryAgent.js
const { callGLM } = require('./glmClient');
const { requireObject, requireArray, AgentOutputError } = require('./output-utils');

const TRENDS = ['improving', 'declining', 'flat'];

const SYSTEM_PROMPT = `You are a progress-tracking assistant for interview prep.

Given a list of past sessions (each with weak_areas and scores), identify:
- The top 3 recurring weak areas across sessions
- Whether scores are trending up, down, or flat over time
- One specific recommendation for what to focus on next (under 2 sentences)

Output ONLY valid JSON, no other text:
{
  "recurring_weak_areas": ["..."],
  "trend": "improving|declining|flat",
  "recommendation": "..."
}`;

/**
 * Rejects output with no weak areas, an unknown trend, or an empty
 * recommendation. Exported for offline tests.
 */
function normalizeSummary(result) {
  const raw = requireObject(result);
  const recurring = requireArray(raw.recurring_weak_areas, 5, 'recurring_weak_areas');
  if (!TRENDS.includes(raw.trend)) {
    throw new AgentOutputError(`trend must be one of ${TRENDS.join('/')} (got ${JSON.stringify(raw.trend)})`);
  }
  const recommendation = typeof raw.recommendation === 'string' ? raw.recommendation.trim() : '';
  if (!recommendation) {
    throw new AgentOutputError('recommendation is missing or empty');
  }
  return { recurring_weak_areas: recurring, trend: raw.trend, recommendation };
}

/**
 * @param {Array<object>} pastSessions - array of {weak_areas, scores} objects
 * @returns {Promise<{recurring_weak_areas: string[], trend: string, recommendation: string}>}
 */
async function summarizeProgress(pastSessions) {
  const userMessage = `Past sessions data:\n${JSON.stringify(pastSessions, null, 2)}`;
  const result = await callGLM(SYSTEM_PROMPT, userMessage, { maxTokens: 500, tag: 'memory' });
  return normalizeSummary(result);
}

module.exports = { summarizeProgress, normalizeSummary };
