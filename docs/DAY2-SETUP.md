# Day 2 setup (about 10 minutes)

Assumes Node 18+ (built-in fetch) and CommonJS (`require`). If your project uses ES modules,
change `require`/`module.exports` to `import`/`export`.

1. Copy into your repo (keep the folder names):
   - `llm/glm.js`
   - `agents/gapAnalyst.js`
   - `routes/gapAnalysis.js`
   - `tests/gapAnalysis.test.js`
   - `scripts/smoke.sh`
   - `docs/API.md`

2. Install helpers:
   ```bash
   npm install cors
   npm install --save-dev supertest
   ```

3. In `server.js`, add (the router line goes after `app.use(express.json())`):
   ```js
   const cors = require("cors");
   app.use(cors());
   app.use("/api/gap-analysis", require("./routes/gapAnalysis")());
   ```

4. Environment variables (put them in `.env`, which must be in `.gitignore`):
   ```
   Z_AI_API_KEY=your-key
   Z_AI_MODEL=glm-5.3          # optional, use the model that already works for you
   Z_AI_BASE_URL=https://api.z.ai/api/paas/v4   # optional
   ```
   A GLM Coding Plan key uses a different endpoint: `https://api.z.ai/api/coding/paas/v4`.

5. Run the tests (no real API calls, the model is mocked):
   ```bash
   node --test tests/gapAnalysis.test.js
   ```

6. Start the server and run the curl script:
   ```bash
   node server.js
   PORT=3000 bash scripts/smoke.sh
   ```

7. Optional: use the same `glmJson` helper in your evaluator so every agent gets JSON mode,
   one retry on bad JSON, a timeout and clear 429 handling.
