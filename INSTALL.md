# Installation guide (Replit / Node) — no `node_modules` in Git or zip

Replit (or any host) should **download dependencies with npm**, not receive a copied `node_modules` folder. That folder is large and platform-specific.

---

## What you transfer (minimal bundle)

Include **only** these paths relative to `export/`:

| Include | Purpose |
|---------|--------|
| `package.json` | Declares dependencies and scripts. |
| `package-lock.json` | **Recommended** — pins exact versions for reproducible `npm ci`. |
| `scripts/copy-ort-wasm.mjs` | Runs after install; copies ORT `.wasm` into `public/ort/`. |
| `src/` | `engine.js`, `server.js`, `cli.js` |
| `public/index.html` | Demo page (optional if you only use the API). |
| `models/` | **`moderation_int8.onnx`**, **`inference_config.json`**, **`moderation_tokenizer/`** (all tokenizer files). |
| `README.md` | Full integration docs (optional but useful). |
| `INSTALL.md` | This file. |
| `.gitignore` | Keeps `node_modules/` and `.cache/` out of Git. |

**Do not include** (Replit will recreate them):

- `node_modules/`
- `.cache/`
- `public/ort/` — **empty until after `npm install`**; `postinstall` fills it from `node_modules/onnxruntime-web/dist`.

---

## Dependencies (what `npm install` downloads)

Declared in `package.json`:

| Package | Role |
|---------|------|
| **`onnxruntime-web@1.14.0`** | Runs the ONNX model in Node using the **WASM** backend (CPU). |
| **`@xenova/transformers@^2.17.2`** | Loads **`AutoTokenizer`** from your local `models/moderation_tokenizer/`. |
| **`express@^4.21.2`** | Serves `POST /api/classify` and static files (`server.js`). |

No native compiler is required for this stack on Replit (WASM path).

---

## One-time setup on Replit

1. Upload or clone the **`export/`** contents at the Repl **root** (so `package.json` is visible).
2. Open the **Shell** and run:

   ```bash
   npm install
   ```

   This will:

   - Download the three packages above into `node_modules/`.
   - Run **`npm run postinstall`** → `node scripts/copy-ort-wasm.mjs` → creates **`public/ort/`** with the ORT wasm files.

3. Start the app:

   ```bash
   npm start
   ```

4. Set the Repl **Run** command to `npm start` if it is not already.

**Reproducible install (if you committed `package-lock.json`):**

```bash
npm ci
```

Same effect: installs exact locked versions, then runs `postinstall`.

---

## Verify install

```bash
npm run classify -- "hello from replit"
```

You should see JSON with `labels`, `probabilities`, `predictedLabel`.

---

## GitHub / zip tips

- **Git:** commit `package.json` + `package-lock.json` + source + `models/`; **never** commit `node_modules/`. `.gitignore` already ignores it.
- **Zip:** delete local `node_modules` first (optional), then zip — much smaller. Recipient runs `npm install` after unzip.
- **Large file:** `moderation_int8.onnx` is tens of MB — OK for GitHub under 100 MB per file; consider **Git LFS** if you replace the model often.

---

## If `public/ort/` stays empty after `npm install`

Run manually:

```bash
node scripts/copy-ort-wasm.mjs
```

If that prints a warning about missing `onnxruntime-web`, run `npm install` again from the same directory as `package.json`.
