# Theraly moderation — Replit / standalone export pack

**Transfer without shipping `node_modules`:** use the minimal file set in **[INSTALL.md](./INSTALL.md)**. Replit runs **`npm install`** and **`postinstall`** to download npm packages and copy ORT WASM into `public/ort/`.

This folder is a **self-contained** copy of the Theraly **3-way** moderation model (**safe** · **toxic_harmful** · **off_platform**) using the **INT8** ONNX head + **MiniLM-compatible** tokenizer assets.

Everything Replit (or any Node 18+ host) needs to **run inference** should live here after you:

1. Copy only the files listed in **INSTALL.md** (models + code + `package.json` / lockfile) — **not** `node_modules`.
2. Run `npm install` inside the folder that contains `package.json`.
3. Run `npm start` (or configure Replit’s **Run** command to the same).

---

## Table of contents

1. [Minimal transfer & install (no `node_modules`)](./INSTALL.md)
2. [What you get](#what-you-get)
3. [Folder layout](#folder-layout)
4. [Quick start on Replit](#quick-start-on-replit)
5. [How inference works](#how-inference-works)
6. [HTTP API (recommended integration)](#http-api-recommended-integration)
7. [Programmatic use (Node import)](#programmatic-use-node-import)
8. [CLI](#cli)
9. [Refreshing the model from the monorepo](#refreshing-the-model-from-the-monorepo)
10. [Security and limits](#security-and-limits)
11. [Troubleshooting](#troubleshooting)

---

## What you get

| Piece | Role |
|--------|------|
| `models/moderation_int8.onnx` | Quantized ONNX graph (MiniLM backbone slice + MLP head → 3 logits). |
| `models/inference_config.json` | Labels, `max_length`, architecture id, pointer to the INT8 file. |
| `models/moderation_tokenizer/` | Local tokenizer (`tokenizer.json`, etc.) for `@xenova/transformers`. |
| `public/ort/` | **onnxruntime-web** WASM binaries (copied by `npm postinstall`). |
| `src/engine.js` | **`TheralyModerationEngine`** — load config, session, tokenizer; `classify(text)`. |
| `src/server.js` | Small **Express** app: static files + `POST /api/classify`. |
| `public/index.html` | Minimal browser UI that calls your API. |

**Not included:** Python training code (that stays in the main monorepo). This pack is **inference-only**.

---

## Folder layout

```
export/
  README.md                 ← this file
  package.json
  scripts/
    copy-ort-wasm.mjs       ← postinstall: copies ORT wasm into public/ort
  src/
    engine.js               ← core modular engine (no Express dependency)
    server.js               ← HTTP wrapper for Replit
    cli.js                    ← optional command-line classify
  public/
    index.html              ← demo page
    ort/                      ← populated after npm install (*.wasm, ort*.js)
  models/
    inference_config.json
    moderation_int8.onnx
    moderation_tokenizer/
      tokenizer.json
      tokenizer_config.json
      special_tokens_map.json
      vocab.txt
```

---

## Quick start on Replit

### 1. Create / open a Repl

Use a **Node.js** template (Node **18+** recommended).

### 2. Upload this folder

- **Preferred:** Zip only the [minimal bundle in INSTALL.md](./INSTALL.md#what-you-transfer-minimal-bundle) (code + `models/` + `package.json` + `package-lock.json` + `scripts/`). **Omit `node_modules/`** — Replit will run `npm install`.
- Unzip at the Repl **root** (so `package.json` is at the top level), **or**
- Use Replit’s Git import if you host this folder in a repository (with `.gitignore` excluding `node_modules/`).

Your Repl file tree should show `package.json` at the Repl root **inside** the uploaded export (i.e. the Repl root equals `export/` contents).

### 3. Install dependencies

In the Shell:

```bash
npm install
```

This runs **`postinstall`** which copies **onnxruntime-web** WASM into `public/ort/`. If `public/ort/` stays empty, see [Troubleshooting](#troubleshooting).

### 4. Start the server

```bash
npm start
```

Replit sets **`PORT`**. The server listens on `0.0.0.0` and uses `process.env.PORT || 3000`.

### 5. Open the demo

- Visit the Repl’s **webview URL** (e.g. `https://<repl-name>.<user>.repl.co/`).
- You should see the demo page; submit text and inspect JSON.

### 6. (Replit UI) Set Run command

In Replit **`.replit`** or **Run** settings, use:

```bash
npm start
```

---

## How inference works

1. **`TheralyModerationEngine`** reads `models/inference_config.json`.
2. It loads **`moderation_int8.onnx`** into **onnxruntime-web** with the **`wasm`** execution provider (good default for Replit; no GPU required).
3. It loads **`AutoTokenizer`** from `models/moderation_tokenizer/` via `@xenova/transformers`.
4. For input text it produces `input_ids` and `attention_mask` (length `max_length`, default **128**), runs the session, reads the **`logits`** output (length **3**).
5. It applies **softmax** to logits → **probabilities** over `safe`, `toxic_harmful`, `off_platform`.
6. It returns the **argmax** label as `predictedLabel` and the max prob as `confidence`.

---

## HTTP API (recommended integration)

### `GET /api/health`

Returns `{ "ok": true, "service": "theraly-moderation-export" }`.

### `POST /api/classify`

**Request**

- Header: `Content-Type: application/json`
- Body:

```json
{ "text": "User comment or chat line to score" }
```

**Success (200)**

```json
{
  "labels": ["safe", "toxic_harmful", "off_platform"],
  "probabilities": [0.82, 0.05, 0.13],
  "logits": [1.2, -0.4, 0.1],
  "predictedLabel": "safe",
  "confidence": 0.82,
  "latencyMs": 45.2
}
```

**Errors**

- `400` — missing/empty `text`.
- `500` — model/WASM/tokenizer failure; body `{ "error": "..." }`.

### Example: `fetch` from another Repl or static page

```javascript
const r = await fetch("https://YOUR-REPL-URL/api/classify", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text: "pm mo ko sa telegram" }),
});
const data = await r.json();
console.log(data.predictedLabel, data.probabilities);
```

### Example: Python on the same Repl (separate process)

```python
import os, urllib.request, json
url = f"http://127.0.0.1:{os.environ.get('PORT','3000')}/api/classify"
req = urllib.request.Request(url, data=json.dumps({"text": "hello"}).encode(), headers={"Content-Type": "application/json"})
print(json.load(urllib.request.urlopen(req)))
```

---

## Programmatic use (Node import)

From another file in the same Repl (same `export/` root):

```javascript
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TheralyModerationEngine } from "./src/engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname); // or path to export root

const engine = new TheralyModerationEngine({
  modelsDir: path.join(root, "models"),
  ortWasmDir: path.join(root, "public", "ort"),
});

await engine.init();
const out = await engine.classify("Some user text");
console.log(out);
```

**Constructor options**

| Option | Default | Meaning |
|--------|---------|---------|
| `modelsDir` | `<export>/models` | Directory with `inference_config.json`, ONNX, `moderation_tokenizer/`. |
| `ortWasmDir` | `<export>/public/ort` | Directory containing ORT `.wasm` files. |

---

## CLI

```bash
npm run classify -- "text to classify here"
```

Prints JSON to stdout (same shape as API response).

---

## Refreshing the model from the monorepo

If you still have the full **webIntentDetector** monorepo where you train:

1. Train / export as usual (produces `models/moderation_int8.onnx`, tokenizer, etc.).
2. From the **monorepo root** run:

   ```bash
   npm run export:replit
   ```

   That runs `tools/replit-export-sync.mjs`, which copies INT8 ONNX, tokenizer, writes a **slim** `export/models/inference_config.json`, and copies ORT WASM into `export/public/ort/`.

3. Re-zip / re-upload the `export/` folder to Replit.

---

## Security and limits

- This endpoint runs **user-provided text** through a neural model — treat it as **untrusted input** (length limits, rate limits, auth). The sample server uses `express.json({ limit: "64kb" })`.
- The model is **not** a legal guarantee of safety; use it as **one signal** alongside human review and policies.
- **PII:** avoid logging raw user content in production without policy/consent.

---

## Troubleshooting

### `public/ort/` is empty after `npm install`

- Ensure `onnxruntime-web` is installed (`npm ls onnxruntime-web`).
- Re-run manually: `node scripts/copy-ort-wasm.mjs`.
- If you installed with `--omit=optional`, retry without omitting optional deps.

### `Error: WASM file not found` or ORT init fails

- Confirm `ort.env.wasm.wasmPaths` points at the folder that contains `ort-wasm-simd.wasm` (or similar). The engine sets it to `public/ort/` with a trailing path separator.

### Tokenizer fails to load

- Confirm `models/moderation_tokenizer/tokenizer.json` exists.
- On some systems, `file://` vs plain path differs; `engine.js` tries `file://` first, then the absolute directory path.

### Replit sleeps / cold start

- First request after sleep may take longer (model + WASM load). Consider a periodic ping to `/api/health` if you need warm instances (mind Replit fair-use).

### Out of memory

- INT8 ONNX is still ~20+ MB in RAM when loaded. Use a Repl tier with sufficient memory for Node + ORT WASM heap.

---

## License / attribution

Use consistent with your main project’s terms. Model weights were produced by your training pipeline; third-party deps include `@xenova/transformers` and `onnxruntime-web` (see their licenses on npm).

---

## Summary for Replit AI / automation

**Goal:** expose `POST /api/classify` with JSON `{ text }` returning 3-way softmax probabilities.

**Steps:** `npm install` → `npm start` → call API from client or server.

**Core module:** import `TheralyModerationEngine` from `./src/engine.js`; call `await engine.init()` once, then `await engine.classify(text)` per request.

**Runtime detail (Node):** this pack uses `import("onnxruntime-web")` and takes **`(await import("onnxruntime-web")).default`** as the ORT namespace (the package exposes a **default** export in ESM). Tokenizer loading uses `env.localModelPath = <modelsDir>` and `AutoTokenizer.from_pretrained("moderation_tokenizer", { local_files_only: true })` so Windows paths do not get mangled into fake Hugging Face URLs.

**Artifacts:** `models/moderation_int8.onnx`, `models/inference_config.json`, `models/moderation_tokenizer/*`, `public/ort/*`.
