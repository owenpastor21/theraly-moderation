/**
 * Copy onnxruntime-web WASM/JS assets into public/ort so Node + browser can load ORT.
 * Run automatically via npm postinstall.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const exportRoot = path.resolve(__dirname, "..");
const dst = path.join(exportRoot, "public", "ort");

const candidates = [
  path.join(exportRoot, "node_modules", "@xenova", "transformers", "node_modules", "onnxruntime-web", "dist"),
  path.join(exportRoot, "node_modules", "onnxruntime-web", "dist"),
];

const src = candidates.find((p) => fs.existsSync(p));
if (!src) {
  console.warn("[copy-ort-wasm] onnxruntime-web dist not found; run npm install in export/");
  process.exit(0);
}

fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (f.endsWith(".wasm") || f.endsWith(".mjs") || f.endsWith(".js")) {
    fs.copyFileSync(path.join(src, f), path.join(dst, f));
  }
}
console.log("[copy-ort-wasm] copied ORT assets to public/ort from", src);
