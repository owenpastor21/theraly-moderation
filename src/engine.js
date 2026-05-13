/**
 * Theraly moderation engine (3-way softmax: safe | toxic_harmful | off_platform).
 * Node.js: loads INT8 ONNX from disk + local tokenizer + ORT WASM from export/public/ort.
 *
 * @module
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPORT_ROOT = path.resolve(__dirname, "..");

function softmax32(logits) {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i]);
  const ex = new Float32Array(logits.length);
  let s = 0;
  for (let i = 0; i < logits.length; i++) {
    ex[i] = Math.exp(Math.min(40, Math.max(-40, logits[i] - max)));
    s += ex[i];
  }
  const inv = s > 0 ? 1 / s : 1;
  for (let i = 0; i < logits.length; i++) ex[i] *= inv;
  return ex;
}

function toBigInt64(data) {
  if (data instanceof BigInt64Array) return data;
  const out = new BigInt64Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = BigInt(data[i]);
  return out;
}

function isThreeWay(cfg) {
  if (cfg.multiclass_softmax === true) return true;
  const L = cfg.labels || [];
  return L.length === 3 && L[0] === "safe" && L[1] === "toxic_harmful" && L[2] === "off_platform";
}

/**
 * Resolves path to the INT8 ONNX file from inference_config.json.
 */
function resolveInt8OnnxPath(modelsDir, config) {
  const name = config?.onnx?.int8;
  if (!name) throw new Error('inference_config.json must include onnx.int8 (e.g. "moderation_int8.onnx")');
  const p = path.join(modelsDir, name);
  if (!fs.existsSync(p)) throw new Error(`Missing ONNX file: ${p}`);
  return p;
}

export class TheralyModerationEngine {
  /**
   * @param {{ modelsDir?: string, ortWasmDir?: string }} [opts]
   *   modelsDir — folder containing inference_config.json, *.onnx, moderation_tokenizer/
   *   ortWasmDir — folder with ort-wasm*.wasm (default: export/public/ort)
   */
  constructor(opts = {}) {
    this.modelsDir = path.resolve(opts.modelsDir || path.join(EXPORT_ROOT, "models"));
    this.ortWasmDir = path.resolve(opts.ortWasmDir || path.join(EXPORT_ROOT, "public", "ort"));
    this._config = null;
    this._session = null;
    this._tokenizer = null;
    this._ort = null;
  }

  async loadConfig() {
    const p = path.join(this.modelsDir, "inference_config.json");
    const raw = fs.readFileSync(p, "utf8");
    this._config = JSON.parse(raw);
    if (this._config.architecture !== "theraly_minilm_mlp_onnx") {
      throw new Error(`Unsupported architecture: ${this._config.architecture}`);
    }
    return this._config;
  }

  /**
   * Loads ONNX session + tokenizer. Call once before classify().
   */
  async init() {
    if (this._session && this._tokenizer) return;
    const t0 = performance.now();
    const config = this._config || (await this.loadConfig());

    const mod = await import("onnxruntime-web");
    const ort = mod.default ?? mod;
    this._ort = ort;
    ort.env.wasm.wasmPaths = path.join(this.ortWasmDir, path.sep);
    ort.env.wasm.numThreads = 1;

    const onnxPath = resolveInt8OnnxPath(this.modelsDir, config);
    const buf = fs.readFileSync(onnxPath);
    this._session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });

    const transformers = await import("@xenova/transformers");
    if (transformers.env?.backends?.onnx?.wasm) {
      transformers.env.backends.onnx.wasm.wasmPaths = path.join(this.ortWasmDir, path.sep);
    }
    transformers.env.allowLocalModels = true;
    if (!transformers.env.cacheDir) {
      transformers.env.cacheDir = path.join(EXPORT_ROOT, ".cache");
    }

    const { AutoTokenizer } = transformers;
    const tokDir = path.join(this.modelsDir, "moderation_tokenizer");
    if (!fs.existsSync(path.join(tokDir, "tokenizer.json"))) {
      throw new Error(`Missing tokenizer at ${tokDir}`);
    }
    transformers.env.localModelPath = this.modelsDir;
    this._tokenizer = await AutoTokenizer.from_pretrained("moderation_tokenizer", { local_files_only: true });

    return performance.now() - t0;
  }

  /**
   * @param {string} text
   * @returns {Promise<{
   *   labels: string[],
   *   probabilities: number[],
   *   logits: number[],
   *   predictedLabel: string,
   *   confidence: number,
   *   latencyMs: number
   * }>}
   */
  async classify(text) {
    const t0 = performance.now();
    await this.init();
    const config = this._config;
    const maxLen = config.max_length ?? 128;

    const raw = await this._tokenizer(text, {
      padding: "max_length",
      truncation: true,
      max_length: maxLen,
    });

    const inputIds = new this._ort.Tensor(
      "int64",
      toBigInt64(raw.input_ids.data),
      raw.input_ids.dims,
    );
    const attn = new this._ort.Tensor(
      "int64",
      toBigInt64(raw.attention_mask.data),
      raw.attention_mask.dims,
    );

    const out = await this._session.run({ input_ids: inputIds, attention_mask: attn });
    const logits = out.logits.data;
    const labels = config.labels;

    let probabilities;
    if (isThreeWay(config) && logits.length === 3) {
      probabilities = softmax32(logits);
    } else {
      probabilities = Array.from(logits);
    }

    const probsArr = Array.from(probabilities);
    let bestIdx = 0;
    for (let i = 1; i < probsArr.length; i++) {
      if (probsArr[i] > probsArr[bestIdx]) bestIdx = i;
    }

    return {
      labels: [...labels],
      probabilities: probsArr,
      logits: Array.from(logits),
      predictedLabel: labels[bestIdx],
      confidence: probsArr[bestIdx],
      latencyMs: performance.now() - t0,
    };
  }
}
