// llm/glm.js - shared helper for Z.ai GLM calls that must return JSON.
// Uses Node 18+ built-in fetch. Reads the same .env variables as
// agents/glmClient.js (ZAI_API_KEY / ZAI_BASE_URL / ZAI_MODEL) so the key
// and endpoint are configured in exactly one place.
const BASE_URL = process.env.ZAI_BASE_URL || 'https://api.z.ai/api/coding/paas/v4';
const TIMEOUT_MS = Number(process.env.ZAI_TIMEOUT_MS) || 45000;

class GlmError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "GlmError";
    this.status = status; // upstream HTTP status, if any
  }
}

async function callOnce({ system, user }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.ZAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.ZAI_MODEL || 'glm-4.6',
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // 429 with code 1113 means insufficient balance / no resource package
      throw new GlmError(`GLM request failed: ${await res.text()}`, res.status);
    }
    const data = await res.json();
    return data.choices[0].message.content;
  } catch (err) {
    if (err.name === "AbortError") throw new GlmError("GLM request timed out", 504);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Calls the model, parses JSON, validates it. Retries once if the output is invalid.
async function glmJson({ system, user, isValid, retries = 1 }) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const text = await callOnce({ system, user });
    try {
      const parsed = JSON.parse(text);
      if (!isValid || isValid(parsed)) return parsed;
    } catch (_) {
      /* fall through and retry */
    }
  }
  throw new GlmError("Model returned invalid JSON", 502);
}

module.exports = { glmJson, GlmError };
