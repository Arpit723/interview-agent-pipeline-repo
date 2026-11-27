// glmClient.js
// Thin wrapper around the Z.ai GLM API (OpenAI-compatible /chat/completions).
// Every agent module calls callGLM(systemPrompt, userMessage) and gets back
// a parsed JS object (already JSON.parse'd, fences stripped).
//
// Harness responsibilities (beyond forwarding the call):
// - Bounded runtime: every request carries a fetch timeout, so a hung call
//   fails loudly instead of blocking the route forever.
// - Classified failures: errors are named by layer (auth / quota / timeout /
//   upstream / parse) so routes can map them to actionable client messages.
// - Informed retries: only transient or parse failures retry once. Auth and
//   quota errors never retry - a dead key must fail fast, not double-spend.
// - Runtime observability: each attempt logs one line with agent, duration,
//   and token usage, so latency and failures are visible without a debugger.

require('dotenv').config();

const ZAI_API_KEY = process.env.ZAI_API_KEY;
const ZAI_BASE_URL = process.env.ZAI_BASE_URL || 'https://api.z.ai/api/coding/paas/v4';
const ZAI_MODEL = process.env.ZAI_MODEL || 'glm-4.6';
// glm-4.5-flash (the free-tier model) is a reasoning model: without this it
// burns tokens thinking first and can leave message.content empty, breaking
// the JSON parse. Only sent when opted in via .env.
const ZAI_THINKING = process.env.ZAI_THINKING;
const FETCH_TIMEOUT_MS = Number(process.env.ZAI_TIMEOUT_MS) || 45000;

// Error names routes can switch on. Anything outside this set is a network
// hiccup and is treated as retryable.
const AUTH = 'GLM_AUTH_FAILED';
const QUOTA = 'GLM_QUOTA_EXCEEDED';
const TIMEOUT = 'GLM_TIMEOUT';
const UPSTREAM = 'GLM_UPSTREAM_ERROR';
const BAD_REQUEST = 'GLM_BAD_REQUEST';
const PARSE = 'AGENT_JSON_PARSE_FAILED';
const RETRYABLE = new Set([PARSE, TIMEOUT, UPSTREAM]);

/**
 * Strips markdown code fences (```json ... ``` or ``` ... ```) that GLM
 * sometimes adds even when told not to.
 */
function stripFences(text) {
  return text
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
}

function httpError(name, status, bodyText) {
  const err = new Error(`${name} (HTTP ${status})`);
  err.name = 'GLMError';
  err.code = name;
  err.status = status;
  err.detail = bodyText.slice(0, 200);
  return err;
}

function classifyHttpError(status, bodyText) {
  if (status === 401 || status === 403) return httpError(AUTH, status, bodyText);
  if (status === 429 || bodyText.includes('1113')) return httpError(QUOTA, status, bodyText);
  if (status === 400) return httpError(BAD_REQUEST, status, bodyText);
  if (status >= 500) return httpError(UPSTREAM, status, bodyText);
  return httpError(BAD_REQUEST, status, bodyText);
}

function logAttempt(tag, startedAt, data) {
  const duration = Date.now() - startedAt;
  const usage = data && data.usage;
  console.log(
    `[GLM] ${tag} ${duration}ms` +
      (usage ? ` tokens_in=${usage.prompt_tokens} tokens_out=${usage.completion_tokens}` : '')
  );
}

async function callGLM(systemPrompt, userMessage, options = {}) {
  const maxTokens = Number.isInteger(options.maxTokens) && options.maxTokens > 0
    ? options.maxTokens
    : 1024;
  const tag = options.tag || 'call';

  const attempt = async (attemptNo, extraReminder = '') => {
    const startedAt = Date.now();
    try {
      const response = await fetch(`${ZAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${ZAI_API_KEY}`
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        body: JSON.stringify({
          model: ZAI_MODEL,
          messages: [
            { role: 'system', content: systemPrompt + extraReminder },
            { role: 'user', content: userMessage }
          ],
          temperature: 0.7,
          max_tokens: maxTokens,
          ...(ZAI_THINKING === 'disabled' ? { thinking: { type: 'disabled' } } : {})
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw classifyHttpError(response.status, errText);
      }

      const data = await response.json();
      const rawText = data.choices?.[0]?.message?.content || '';
      const cleaned = stripFences(rawText);
      const parsed = JSON.parse(cleaned); // throws SyntaxError if not valid JSON
      logAttempt(`${tag} attempt=${attemptNo} ok`, startedAt, data);
      return parsed;
    } catch (err) {
      const duration = Date.now() - startedAt;
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        const timeoutErr = new Error(`${TIMEOUT} after ${FETCH_TIMEOUT_MS}ms`);
        timeoutErr.code = TIMEOUT;
        console.error(`[GLM] ${tag} attempt=${attemptNo} ${TIMEOUT} after ${duration}ms`);
        throw timeoutErr;
      }
      if (err.name === 'GLMError') {
        console.error(`[GLM] ${tag} attempt=${attemptNo} ${err.code} HTTP ${err.status}: ${err.detail}`);
        throw err;
      }
      if (err instanceof SyntaxError) {
        console.error(`[GLM] ${tag} attempt=${attemptNo} ${PARSE} after ${duration}ms`);
        const parseErr = new Error(PARSE);
        parseErr.code = PARSE;
        throw parseErr;
      }
      // fetch() network failure (DNS, connection reset, ...)
      console.error(`[GLM] ${tag} attempt=${attemptNo} NETWORK_ERROR after ${duration}ms: ${err.message}`);
      const netErr = new Error('GLM_NETWORK_ERROR');
      netErr.code = UPSTREAM;
      throw netErr;
    }
  };

  try {
    return await attempt(1);
  } catch (firstErr) {
    if (!RETRYABLE.has(firstErr.code)) {
      throw firstErr; // auth/quota/bad-request: retrying cannot succeed
    }
    console.warn(`[GLM] ${tag} retrying once (${firstErr.code})`);
    try {
      return await attempt(
        2,
        '\n\nIMPORTANT: Output ONLY raw JSON. No markdown fences, no preamble, no explanation text before or after the JSON.'
      );
    } catch (secondErr) {
      throw secondErr.code ? secondErr : firstErr;
    }
  }
}

module.exports = { callGLM };
