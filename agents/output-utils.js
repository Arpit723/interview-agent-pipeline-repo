// output-utils.js
// Shared helpers for validating + normalizing LLM outputs at the boundary.
// The model is treated as an unreliable component: drift is coerced where
// safe (score range, string coercion) and rejected with a classified error
// where not (missing fields), so routes never persist garbage.

class AgentOutputError extends Error {
  constructor(detail) {
    super(`AGENT_OUTPUT_INVALID: ${detail}`);
    this.name = 'AgentOutputError';
    this.code = 'AGENT_OUTPUT_INVALID';
  }
}

function requireObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AgentOutputError('response is not a JSON object');
  }
  return value;
}

function toStringArray(value, max) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (item == null ? '' : String(item).trim()))
    .filter((item) => item)
    .slice(0, max);
}

function requireArray(value, max, label) {
  const arr = toStringArray(value, max);
  if (arr.length === 0) {
    throw new AgentOutputError(`${label} is missing or empty`);
  }
  return arr;
}

function clampScore(value, label) {
  // Strict on purpose: Number(null), Number(''), Number(false) are all 0,
  // and silently persisting a 0 score for a real answer is worse than
  // rejecting the output and asking the model again.
  const n = typeof value === 'number'
    ? Math.round(value)
    : (typeof value === 'string' && value.trim() !== '' ? Math.round(Number(value)) : NaN);
  if (!Number.isFinite(n)) {
    throw new AgentOutputError(`${label} is not numeric (got ${JSON.stringify(value)})`);
  }
  return Math.min(10, Math.max(0, n));
}

module.exports = { AgentOutputError, requireObject, requireArray, toStringArray, clampScore };
