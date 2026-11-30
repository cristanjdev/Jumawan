/**
 * The trained models, in a form that can be saved as JSON and run without any ML library:
 *  - TfidfVectorizer: turns a question into word / word-pair weights (the browser model's input)
 *  - SoftmaxClassifier: multinomial logistic regression, the intent classifier (browser and server)
 *  - Adapter: a 256x256 matrix fine-tuned on top of the base embedding model (server)
 */
import { correctSpelling, intentFeatures, rawWords } from "./text.js";

// ---- Saving numbers compactly ---------------------------------------------------------------------------

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(text: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(text, "base64"));
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** 8-bit numbers with one scale per row of `cols` (about 1% error, a quarter of the size) */
export interface PackedMatrix {
  rows: number;
  cols: number;
  scales: number[];
  data: string;
}
export function packMatrix(m: Float32Array, rows: number, cols: number): PackedMatrix {
  const bytes = new Int8Array(rows * cols);
  const scales: number[] = [];
  for (let r = 0; r < rows; r++) {
    let max = 0;
    for (let c = 0; c < cols; c++) max = Math.max(max, Math.abs(m[r * cols + c]));
    const scale = max / 127 || 1;
    scales.push(Number(scale.toPrecision(6)));
    for (let c = 0; c < cols; c++) bytes[r * cols + c] = Math.round(m[r * cols + c] / scale);
  }
  return { rows, cols, scales, data: toBase64(new Uint8Array(bytes.buffer)) };
}
export function unpackMatrix(p: PackedMatrix): Float32Array {
  const bytes = new Int8Array(fromBase64(p.data).buffer);
  const out = new Float32Array(p.rows * p.cols);
  for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) out[r * p.cols + c] = bytes[r * p.cols + c] * p.scales[r];
  return out;
}

// ---- Intent classifier --------------------------------------------------------------------------------

export interface SavedClassifier {
  labels: string[];
  weights: PackedMatrix;
  bias: number[];
}

export class SoftmaxClassifier {
  readonly labels: string[];
  readonly dims: number;
  private weights: Float32Array;
  private bias: Float32Array;

  constructor(labels: string[], weights: Float32Array, bias: Float32Array) {
    this.labels = labels;
    this.weights = weights;
    this.bias = bias;
    this.dims = weights.length / labels.length;
  }

  static load(saved: SavedClassifier) {
    return new SoftmaxClassifier(saved.labels, unpackMatrix(saved.weights), Float32Array.from(saved.bias));
  }

  save(): SavedClassifier {
    return { labels: this.labels, weights: packMatrix(this.weights, this.labels.length, this.dims), bias: [...this.bias].map((b) => Number(b.toFixed(5))) };
  }

  /** Probability of each label for a dense input, or for a sparse one given as index -> value */
  probabilities(x: Float32Array | Map<number, number>): Float32Array {
    const C = this.labels.length;
    const logits = new Float32Array(C);
    for (let c = 0; c < C; c++) {
      let s = this.bias[c];
      const row = c * this.dims;
      if (x instanceof Map) for (const [i, v] of x) s += this.weights[row + i] * v;
      else for (let i = 0; i < this.dims; i++) s += this.weights[row + i] * x[i];
      logits[c] = s;
    }
    return softmax(logits);
  }
}

export function softmax(logits: Float32Array): Float32Array {
  let max = -Infinity;
  for (const v of logits) max = Math.max(max, v);
  let sum = 0;
  const out = new Float32Array(logits.length);
  for (let i = 0; i < logits.length; i++) sum += out[i] = Math.exp(logits[i] - max);
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

// ---- TF-IDF features ------------------------------------------------------------------------------------

export interface SavedVectorizer {
  features: string[];
  idf: number[];
  /** Plain words seen in training or in the portfolio, for fixing typos */
  words: string[];
}

export class TfidfVectorizer {
  readonly index: Map<string, number>;
  private idf: Float32Array;
  private words: Set<string>;

  constructor(saved: SavedVectorizer) {
    this.index = new Map(saved.features.map((f, i) => [f, i]));
    this.idf = Float32Array.from(saved.idf);
    this.words = new Set(saved.words);
  }

  /** Builds the vocabulary from training texts: features seen at least `minCount` times */
  static fit(texts: string[], extraWords: string[], minCount = 2): SavedVectorizer {
    const counts = new Map<string, number>();
    const docFreq = new Map<string, number>();
    for (const t of texts) {
      const feats = intentFeatures(t);
      for (const f of feats) counts.set(f, (counts.get(f) ?? 0) + 1);
      for (const f of new Set(feats)) docFreq.set(f, (docFreq.get(f) ?? 0) + 1);
    }
    const features = [...counts].filter(([f, n]) => n >= minCount || !f.includes("_")).map(([f]) => f).sort();
    const idf = features.map((f) => Number((Math.log((1 + texts.length) / (1 + (docFreq.get(f) ?? 0))) + 1).toFixed(4)));
    const words = [...new Set([...texts.flatMap(rawWords), ...extraWords])].filter((w) => w.length >= 3).sort();
    return { features, idf, words };
  }

  /** Sparse, unit-length TF-IDF vector */
  transform(text: string): Map<number, number> {
    const fixed = correctSpelling(rawWords(text), this.words).join(" ");
    const out = new Map<number, number>();
    for (const f of intentFeatures(fixed)) {
      const i = this.index.get(f);
      if (i !== undefined) out.set(i, (out.get(i) ?? 0) + this.idf[i]);
    }
    let norm = 0;
    for (const v of out.values()) norm += v * v;
    norm = Math.sqrt(norm) || 1;
    for (const [i, v] of out) out.set(i, v / norm);
    return out;
  }

  get size() {
    return this.index.size;
  }
}

// ---- Fine-tuned adapter ---------------------------------------------------------------------------------

/** y = W x (then normalised), applied to question embeddings before searching */
export function applyAdapter(w: Float32Array, x: Float32Array): Float32Array {
  const n = x.length;
  const y = new Float32Array(n);
  let norm = 0;
  for (let r = 0; r < n; r++) {
    let s = 0;
    for (let c = 0; c < n; c++) s += w[r * n + c] * x[c];
    y[r] = s;
    norm += s * s;
  }
  norm = Math.sqrt(norm) || 1;
  for (let r = 0; r < n; r++) y[r] /= norm;
  return y;
}
