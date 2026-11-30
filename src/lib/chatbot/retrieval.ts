/**
 * Search over the portfolio's pieces (projects, certificates, jobs, ...):
 *  - Bm25Index: classic keyword ranking (what search engines used before neural models); runs in the browser
 *  - DenseIndex: meaning-based search with the embedding model and its fine-tuned adapter; runs on the server
 */
import type { Doc } from "./knowledge.js";
import { contentWords } from "./text.js";
import { dot, embed, type EmbeddingModel } from "./embedder.js";
import { applyAdapter } from "./models.js";

export interface SearchHit {
  doc: Doc;
  /** 0..1, comparable between questions */
  score: number;
}

export class Bm25Index {
  private docs: Doc[];
  private tf: Map<string, number>[] = [];
  private lengths: number[] = [];
  private df = new Map<string, number>();
  private avgLength = 0;
  readonly vocabulary = new Set<string>();

  constructor(docs: Doc[], private k1 = 1.2, private b = 0.6) {
    this.docs = docs;
    for (const doc of docs) {
      // The title counts three times: a word in the name matters more than one in the write-up
      const words = [...contentWords(doc.title), ...contentWords(doc.title), ...contentWords(doc.title), ...contentWords(doc.text)];
      const tf = new Map<string, number>();
      for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
      this.tf.push(tf);
      this.lengths.push(words.length);
      for (const w of tf.keys()) {
        this.df.set(w, (this.df.get(w) ?? 0) + 1);
        this.vocabulary.add(w);
      }
    }
    this.avgLength = this.lengths.reduce((a, b) => a + b, 0) / Math.max(1, docs.length);
  }

  private idf(word: string) {
    const n = this.df.get(word) ?? 0;
    return Math.log(1 + (this.docs.length - n + 0.5) / (n + 0.5));
  }

  search(text: string, limit = 5): SearchHit[] {
    const words = [...new Set(contentWords(text))].filter((w) => this.df.has(w));
    if (!words.length) return [];
    // Best possible score for these words, so scores read as a 0..1 match strength
    const ceiling = words.reduce((s, w) => s + this.idf(w) * (this.k1 + 1), 0);
    const hits: SearchHit[] = [];
    this.docs.forEach((doc, i) => {
      let s = 0;
      for (const w of words) {
        const f = this.tf[i].get(w);
        if (!f) continue;
        s += (this.idf(w) * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.lengths[i]) / this.avgLength));
      }
      if (s > 0) hits.push({ doc, score: s / ceiling });
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

export class DenseIndex {
  private matrix: Float32Array;
  readonly dims: number;

  constructor(private docs: Doc[], private model: EmbeddingModel, private adapter: Float32Array | null) {
    this.dims = model.dims;
    this.matrix = new Float32Array(docs.length * model.dims);
    docs.forEach((doc, i) => {
      const v = embed(model, `${doc.title}. ${doc.text}`);
      if (v) this.matrix.set(v, i * model.dims);
    });
  }

  queryVector(text: string): Float32Array | null {
    const v = embed(this.model, text);
    if (!v) return null;
    return this.adapter ? applyAdapter(this.adapter, v) : v;
  }

  search(text: string, limit = 5): SearchHit[] {
    const q = this.queryVector(text);
    if (!q) return [];
    return this.docs
      .map((doc, i) => ({ doc, score: dot(q, this.matrix, i * this.dims) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

/**
 * The server's search: meaning (embeddings) and keywords (BM25) together, so both "anything for
 * hospitals?" (clinic) and exact names find the right piece.
 */
export class HybridSearcher {
  constructor(private dense: DenseIndex, private bm25: Bm25Index, private docs: Doc[], readonly threshold: number, private denseWeight = 0.65) {}

  search(text: string, limit = 5): SearchHit[] {
    const dense = new Map(this.dense.search(text, this.docs.length).map((h) => [h.doc.id, h.score]));
    const keyword = new Map(this.bm25.search(text, this.docs.length).map((h) => [h.doc.id, h.score]));
    return this.docs
      .map((doc) => ({ doc, score: this.denseWeight * Math.max(0, dense.get(doc.id) ?? 0) + (1 - this.denseWeight) * (keyword.get(doc.id) ?? 0) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

/** The browser's search: keywords only */
export class KeywordSearcher {
  constructor(private bm25: Bm25Index, readonly threshold: number) {}
  search(text: string, limit = 5) {
    return this.bm25.search(text, limit);
  }
}
