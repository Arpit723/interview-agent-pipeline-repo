// routes/gapAnalysis.js - POST /api/gap-analysis (login required)
const express = require("express");
const { analyzeGap } = require("../agents/gapAnalyst");
const { requireAuth } = require("../lib/auth");

module.exports = function createGapAnalysisRouter(deps = {}) {
  const router = express.Router();

  router.use(requireAuth);

  router.post("/", async (req, res) => {
    const { jd, cv } = req.body || {};
    const ok = (s) => typeof s === "string" && s.trim().length >= 30 && s.length <= 20000;
    if (!ok(jd) || !ok(cv)) {
      return res.status(400).json({
        error: "jd and cv are required strings (30 to 20000 characters each).",
      });
    }
    try {
      const result = await analyzeGap({ jd, cv }, deps);
      return res.json(result);
    } catch (err) {
      console.error("gap-analysis failed:", err.message);
      if (err.status === 429) {
        return res.status(503).json({ error: "AI service is out of quota or rate limited. Try again later." });
      }
      if (err.status === 504) {
        return res.status(504).json({ error: "AI service timed out." });
      }
      return res.status(502).json({ error: "AI service returned an unusable response." });
    }
  });

  return router;
};
