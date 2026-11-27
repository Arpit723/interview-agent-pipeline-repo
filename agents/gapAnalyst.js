// agents/gapAnalyst.js - compares a job description with a CV.
const { glmJson: defaultGlmJson } = require("../llm/glm");

const SYSTEM = `You are a senior technical recruiter. Compare the job description with the candidate CV.
Return ONLY a JSON object with exactly these keys:
{
  "matchScore": number between 0 and 100,
  "matchedSkills": array of strings (skills the job asks for that the CV shows),
  "missingSkills": array of strings (skills the job asks for that the CV does not show),
  "focusTopics": array of up to 6 strings (interview topics the candidate should study first)
}
Use only information present in the two texts. Do not invent skills.`;

const isStringArray = (v) => Array.isArray(v) && v.every((s) => typeof s === "string");

function isValid(r) {
  return Boolean(
    r &&
      typeof r.matchScore === "number" &&
      r.matchScore >= 0 &&
      r.matchScore <= 100 &&
      isStringArray(r.matchedSkills) &&
      isStringArray(r.missingSkills) &&
      isStringArray(r.focusTopics)
  );
}

async function analyzeGap({ jd, cv }, deps = {}) {
  const glmJson = deps.glmJson || defaultGlmJson;
  const result = await glmJson({
    system: SYSTEM,
    user: `JOB DESCRIPTION:\n${jd}\n\nCV:\n${cv}`,
    isValid,
  });
  return {
    matchScore: Math.round(result.matchScore),
    matchedSkills: result.matchedSkills,
    missingSkills: result.missingSkills,
    focusTopics: result.focusTopics.slice(0, 6),
  };
}

module.exports = { analyzeGap, isValid };
