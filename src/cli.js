/**
 * CLI: node src/cli.js "your comment text here"
 */
import { TheralyModerationEngine } from "./engine.js";

const text = process.argv.slice(2).join(" ").trim();
if (!text) {
  console.error('Usage: npm run classify -- "text to classify"');
  process.exit(1);
}

const engine = new TheralyModerationEngine();
await engine.init();
const out = await engine.classify(text);
console.log(JSON.stringify(out, null, 2));
