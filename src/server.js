/**
 * Minimal HTTP server for Replit: serves static demo + POST /api/classify
 */
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TheralyModerationEngine } from "./engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const app = express();
app.use(express.json({ limit: "64kb" }));
app.use("/ort", express.static(path.join(root, "public", "ort")));
app.use("/models", express.static(path.join(root, "models")));
app.use(express.static(path.join(root, "public")));

const engine = new TheralyModerationEngine({ modelsDir: path.join(root, "models") });

let initPromise = null;
function ensureInit() {
  if (!initPromise) initPromise = engine.init();
  return initPromise;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "theraly-moderation-export" });
});

app.post("/api/classify", async (req, res) => {
  try {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    if (!text.trim()) {
      res.status(400).json({ error: "body must include non-empty string field `text`" });
      return;
    }
    await ensureInit();
    const result = await engine.classify(text);
    res.json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`Theraly moderation export listening on http://0.0.0.0:${port}`);
  console.log("  POST /api/classify  { \"text\": \"...\" }");
  console.log("  GET  /              demo page");
});
