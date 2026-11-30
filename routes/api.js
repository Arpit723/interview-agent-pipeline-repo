// api.js
// Routes for the interview pipeline. The LLM is called only by
// POST /questions, POST /evaluate (scores + feedback + model answer in one
// call - the former evaluator and coach agents merged for latency), and
// GET /progress when its cached summary is stale - GET /history is pure DB
// and never calls the LLM.

const express = require('express');
const router = express.Router();

const { generateQuestions } = require('../agents/interviewerAgent');
const { evaluateAnswer } = require('../agents/evaluatorAgent');
const { summarizeProgress } = require('../agents/memoryAgent');

const db = require('../db/init');
const { requireAuth } = require('../lib/auth');

// Everything in this router needs a logged-in account.
router.use(requireAuth);

const insertSession = db.prepare('INSERT INTO sessions (job_description, user_id) VALUES (?, ?)');
const insertQuestion = db.prepare(`
  INSERT INTO questions (session_id, position, question_type, question)
  VALUES (@session_id, @position, @question_type, @question)
`);
const getQuestionById = db.prepare('SELECT * FROM questions WHERE id = ?');
const getSessionById = db.prepare('SELECT * FROM sessions WHERE id = ?');
const getSessionOwnerEmail = db.prepare('SELECT email FROM users WHERE id = ?');
const getAllSessions = db.prepare('SELECT * FROM sessions ORDER BY id DESC');
const getSessionsByUser = db.prepare('SELECT * FROM sessions WHERE user_id = ? ORDER BY id DESC');
const getQuestionsBySession = db.prepare('SELECT * FROM questions WHERE session_id = ? ORDER BY position');
const getAllQaPairs = db.prepare('SELECT * FROM qa_pairs');
const getQaPairsByUser = db.prepare(`
  SELECT * FROM qa_pairs WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)
`);
const getQaCount = db.prepare('SELECT COUNT(*) AS count FROM qa_pairs');
const getQaCountByUser = db.prepare(`
  SELECT COUNT(*) AS count FROM qa_pairs WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)
`);
const getProgressCache = db.prepare('SELECT * FROM progress_cache WHERE user_id = ?');
const upsertProgressCache = db.prepare(`
  INSERT INTO progress_cache (user_id, summary, qa_count, computed_at)
  VALUES (?, ?, ?, datetime('now'))
  ON CONFLICT(user_id) DO UPDATE SET
    summary = excluded.summary,
    qa_count = excluded.qa_count,
    computed_at = excluded.computed_at
`);

// Keyed on question_id (unique index), so re-submitting an answer for a
// question the user already answered updates that row instead of inserting a
// duplicate - a client retry can never create a second qa_pair. Feedback and
// model_answer now arrive from the same LLM call as the scores, so they are
// written together with everything else.
const upsertQaPair = db.prepare(`
  INSERT INTO qa_pairs
    (session_id, question_id, question, question_type, answer,
     score_technical, score_structure, score_clarity, weak_areas,
     feedback, model_answer)
  VALUES
    (@session_id, @question_id, @question, @question_type, @answer,
     @score_technical, @score_structure, @score_clarity, @weak_areas,
     @feedback, @model_answer)
  ON CONFLICT(question_id) DO UPDATE SET
    answer = excluded.answer,
    score_technical = excluded.score_technical,
    score_structure = excluded.score_structure,
    score_clarity = excluded.score_clarity,
    weak_areas = excluded.weak_areas,
    feedback = excluded.feedback,
    model_answer = excluded.model_answer
  RETURNING id
`);

function parseJsonArray(value) {
  if (value === null || value === undefined) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseJsonObject(value) {
  if (value === null || value === undefined) {
    return null;
  }
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// Classified LLM failures map to messages that tell the operator how to fix
// the problem, instead of a generic 500 hiding an expired key or empty quota.
const LLM_ERROR_MESSAGES = {
  GLM_AUTH_FAILED: 'LLM authentication failed - check ZAI_API_KEY in .env and restart the server',
  GLM_QUOTA_EXCEEDED: 'LLM quota exhausted - recharge the Z.ai account, or keep ZAI_MODEL on the free glm-4.5-flash',
  GLM_TIMEOUT: 'LLM request timed out - please try again',
  GLM_UPSTREAM_ERROR: 'LLM service unavailable - please try again shortly',
  GLM_BAD_REQUEST: 'LLM rejected the request - check ZAI_MODEL and ZAI_BASE_URL in .env',
  AGENT_JSON_PARSE_FAILED: 'LLM returned invalid JSON twice - please try again',
  AGENT_OUTPUT_INVALID: 'LLM returned malformed output - please try again',
};

function sendLLMError(res, err, fallbackMessage) {
  console.error(err);
  if (err && err.code && LLM_ERROR_MESSAGES[err.code]) {
    return res.status(502).json({ error: LLM_ERROR_MESSAGES[err.code] });
  }
  return res.status(500).json({ error: fallbackMessage });
}

// Answer-side fields merged into a question view for /api/history.
function qaDetails(qa) {
  return {
    answer: qa.answer,
    scores: {
      technical_accuracy: qa.score_technical,
      structure: qa.score_structure,
      clarity: qa.score_clarity,
    },
    weak_areas: parseJsonArray(qa.weak_areas),
    feedback: parseJsonArray(qa.feedback),
    model_answer: qa.model_answer,
  };
}

function buildProgressView(userId, totalCount) {
  const cached = getProgressCache.get(userId);
  if (!cached) {
    return null;
  }
  return {
    summary: parseJsonObject(cached.summary),
    computedAt: cached.computed_at,
    stale: cached.qa_count !== totalCount,
  };
}

// FR2 - Interviewer Agent (Day 2). Questions are persisted alongside the
// session so they survive a page refresh and appear in history unanswered.
router.post('/questions', async (req, res) => {
  const { jobDescription } = req.body;
  if (typeof jobDescription !== 'string' || jobDescription.trim() === '') {
    return res.status(400).json({ error: 'jobDescription is required' });
  }
  try {
    const result = await generateQuestions(jobDescription);
    if (!Array.isArray(result.questions) || result.questions.length === 0) {
      throw new Error('Interviewer agent returned no questions');
    }
    const persist = db.transaction(() => {
      const sessionInfo = insertSession.run(jobDescription, req.user.id);
      const sessionId = Number(sessionInfo.lastInsertRowid);
      const questions = result.questions.map((q, index) => {
        const type = typeof q.type === 'string' && q.type ? q.type : 'technical';
        const text = typeof q.question === 'string' ? q.question : String(q.question);
        const info = insertQuestion.run({
          session_id: sessionId,
          position: index + 1,
          question_type: type,
          question: text,
        });
        return { id: Number(info.lastInsertRowid), position: index + 1, type, question: text };
      });
      return { sessionId, questions };
    });
    return res.json(persist());
  } catch (err) {
    return sendLLMError(res, err, 'Failed to generate questions');
  }
});

// FR4 + FR5 - Evaluator and Coach merged into one call. Idempotent per
// question: submitting an answer for an already-answered question updates the
// existing qa_pair. The response carries scores, weak_areas, feedback, and
// the model answer together, so the client needs no second round-trip.
router.post('/evaluate', async (req, res) => {
  const { answer } = req.body;
  const questionId = Number(req.body.questionId);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return res.status(400).json({ error: 'questionId is required and must be a positive integer' });
  }
  if (typeof answer !== 'string' || answer.trim() === '') {
    return res.status(400).json({ error: 'answer must be a non-empty string' });
  }
  const question = getQuestionById.get(questionId);
  if (!question) {
    return res.status(404).json({ error: `No question found with id ${questionId}` });
  }
  const owningSession = getSessionById.get(question.session_id);
  if (!owningSession || (owningSession.user_id !== req.user.id && req.user.role !== 'admin')) {
    return res.status(403).json({ error: 'This question belongs to another account' });
  }
  try {
    const result = await evaluateAnswer(question.question, answer);
    const { id } = upsertQaPair.get({
      session_id: question.session_id,
      question_id: question.id,
      question: question.question,
      question_type: question.question_type,
      answer,
      score_technical: result.scores.technical_accuracy,
      score_structure: result.scores.structure,
      score_clarity: result.scores.clarity,
      weak_areas: JSON.stringify(result.weak_areas),
      feedback: JSON.stringify(result.feedback),
      model_answer: result.model_answer,
    });
    return res.json({ qaPairId: id, ...result });
  } catch (err) {
    return sendLLMError(res, err, 'Failed to evaluate answer');
  }
});

// FR7 - Session history. Pure DB read (no LLM): the account's own sessions
// (all users' sessions for admins, each tagged with its owner email), with
// their persisted questions, answered or not, plus the cached progress
// summary if one exists.
router.get('/history', (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const sessions = isAdmin ? getAllSessions.all() : getSessionsByUser.all(req.user.id);
    const sessionIds = new Set(sessions.map((s) => s.id));

    const qaRows = getAllQaPairs.all().filter((row) => sessionIds.has(row.session_id));
    const qaByQuestionId = new Map();
    const legacyQaBySessionId = new Map();
    for (const row of qaRows) {
      if (row.question_id == null) {
        if (!legacyQaBySessionId.has(row.session_id)) {
          legacyQaBySessionId.set(row.session_id, []);
        }
        legacyQaBySessionId.get(row.session_id).push(row);
      } else {
        qaByQuestionId.set(row.question_id, row);
      }
    }

    const ownerEmailCache = new Map();
    const ownerEmail = (userId) => {
      if (userId == null) {
        return null;
      }
      if (!ownerEmailCache.has(userId)) {
        const row = getSessionOwnerEmail.get(userId);
        ownerEmailCache.set(userId, row ? row.email : null);
      }
      return ownerEmailCache.get(userId);
    };

    const view = sessions.map((session) => {
      const questions = getQuestionsBySession.all(session.id).map((q) => {
        const qa = qaByQuestionId.get(q.id);
        return {
          id: q.id,
          position: q.position,
          type: q.question_type,
          question: q.question,
          answered: Boolean(qa),
          ...(qa ? qaDetails(qa) : {}),
        };
      });
      // Rows written before questions were persisted (question_id NULL).
      const legacy = (legacyQaBySessionId.get(session.id) || []).map((qa) => ({
        id: null,
        position: null,
        type: qa.question_type,
        question: qa.question,
        answered: true,
        ...qaDetails(qa),
      }));
      return {
        sessionId: session.id,
        jobDescription: session.job_description,
        createdAt: session.created_at,
        ...(isAdmin ? { ownerEmail: ownerEmail(session.user_id) } : {}),
        questions: questions.concat(legacy),
      };
    });

    const qaCount = isAdmin ? getQaCount.get().count : getQaCountByUser.get(req.user.id).count;
    if (view.length === 0) {
      return res.json({ message: 'No sessions yet', sessions: [], progress: null });
    }
    return res.json({ sessions: view, progress: buildProgressView(req.user.id, qaCount) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load session history' });
  }
});

// FR7 - Memory Agent, run only on demand. Serves the account's cached summary
// unless new answers have arrived since it was computed.
router.get('/progress', async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const rows = isAdmin ? getAllQaPairs.all() : getQaPairsByUser.all(req.user.id);
    const qaCount = isAdmin ? getQaCount.get().count : getQaCountByUser.get(req.user.id).count;
    if (qaCount === 0) {
      return res.json({
        summary: null,
        message: 'Answer some questions first',
        computedAt: null,
        cached: false,
        stale: false,
      });
    }
    const cached = getProgressCache.get(req.user.id);
    if (cached && cached.qa_count === qaCount) {
      return res.json({
        summary: parseJsonObject(cached.summary),
        computedAt: cached.computed_at,
        cached: true,
        stale: false,
      });
    }
    const pastSessions = rows.map((row) => ({
      scores: {
        technical_accuracy: row.score_technical,
        structure: row.score_structure,
        clarity: row.score_clarity,
      },
      weak_areas: parseJsonArray(row.weak_areas),
    }));
    const summary = await summarizeProgress(pastSessions);
    upsertProgressCache.run(req.user.id, JSON.stringify(summary), qaCount);
    const fresh = getProgressCache.get(req.user.id);
    return res.json({ summary, computedAt: fresh.computed_at, cached: false, stale: false });
  } catch (err) {
    return sendLLMError(res, err, 'Failed to summarize progress');
  }
});

module.exports = router;
