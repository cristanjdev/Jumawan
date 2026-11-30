/**
 * Trains the portfolio chatbot. Runs before every Vercel build (after the content snapshot), so the bot
 * always knows the published content; takes under a minute and needs no GPU or Python.
 *
 *   npm run chatbot:train   train with the settings in hyperparams.json
 *   npm run chatbot:tune    first search for the best settings (5-fold cross-validation, a few minutes),
 *                           save them to hyperparams.json, then train
 *
 * 1. Knowledge: the content snapshot + src/data/chatbot/profile.json
 * 2. Dataset: the examples in dataset.ts, filled in with real names, then augmented (typos, openers like
 *    "can you tell me...") and masked the way live questions are
 * 3. Browser model: TF-IDF features -> softmax intent classifier
 * 4. Server model: potion-base-8M embeddings -> a second softmax classifier (combined with the first),
 *    plus a 256x256 adapter fine-tuned on the portfolio's own text (inverse cloze task, early stopping)
 * 5. Evaluation on held-out questions (never trained on) and a quality gate: if the new model scores
 *    below the floor, the last good files are kept and the build carries on
 *
 * Writes public/chatbot/bot.json (browser), public/chatbot/server.json (Vercel function) and
 * scripts/chatbot/REPORT.md.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocs, buildKnowledge, type Doc, type Knowledge, type Profile } from "../../src/lib/chatbot/knowledge";
import { EntityIndex } from "../../src/lib/chatbot/entities";
import { INTENTS } from "../../src/lib/chatbot/engine";
import { embed, embedSum, normalize, type EmbeddingModel } from "../../src/lib/chatbot/embedder";
import { SoftmaxClassifier, TfidfVectorizer, packMatrix, unpackMatrix, softmax } from "../../src/lib/chatbot/models";
import { browserBot, serverBot, type BrowserBundle, type ServerBundle } from "../../src/lib/chatbot/bot";
import { rawWords, contentWords } from "../../src/lib/chatbot/text";
import { FINAL_SET, FRESH_SET, HOLDOUT_SET, MORE_TRAINING, TEST_SET, TRAINING } from "./dataset";
import { chatbotFile as out, loadBaseModel, scoreEngine, scoreSite, type Case } from "./evaluate";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HYPER_FILE = join(root, "scripts", "chatbot", "hyperparams.json");
const TUNE = process.argv.includes("--tune");
const FORCE = process.argv.includes("--force");
/** The share of held-out questions a new model must get right to replace the saved one */
const QUALITY_FLOOR = 0.85;

const started = Date.now();
const log: string[] = [];
const say = (line = "") => {
  console.log(line);
  log.push(line);
};
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

// Deterministic randomness, so every build trains the same model from the same content
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Settings ---------------------------------------------------------------------------------------------

interface Hyper {
  tfidf: { minCount: number; l2: number; epochs: number; lr: number };
  embedding: { l2: number; epochs: number; lr: number };
  tfidfWeight: number;
  adapter: { lr: number; l2: number; tau: number; epochs: number; batch: number };
  tuned?: { at: string; cv: Record<string, number> };
}
const DEFAULTS: Hyper = {
  tfidf: { minCount: 2, l2: 1e-4, epochs: 300, lr: 0.05 },
  embedding: { l2: 1e-5, epochs: 400, lr: 0.03 },
  tfidfWeight: 0.5,
  adapter: { lr: 2e-3, l2: 1e-3, tau: 0.05, epochs: 12, batch: 16 },
};
const loadHyper = (): Hyper => (existsSync(HYPER_FILE) ? { ...DEFAULTS, ...JSON.parse(readFileSync(HYPER_FILE, "utf8")) } : DEFAULTS);

// ---- Softmax regression (the intent classifiers) --------------------------------------------------------

type Sparse = { idx: Int32Array; val: Float32Array };
const fromMap = (m: Map<number, number>): Sparse => ({ idx: Int32Array.from(m.keys()), val: Float32Array.from(m.values()) });
const fromDense = (v: Float32Array): Sparse => ({ idx: Int32Array.from(v.keys()), val: v });

function trainSoftmax(X: Sparse[], y: number[], C: number, D: number, opts: { epochs: number; lr: number; l2: number }) {
  const W = new Float32Array(C * D);
  const b = new Float32Array(C);
  const mW = new Float32Array(C * D), vW = new Float32Array(C * D), mb = new Float32Array(C), vb = new Float32Array(C);
  const counts = new Array(C).fill(0);
  y.forEach((c) => counts[c]++);
  // Each intent counts the same, however many examples it has
  const classWeight = counts.map((n) => (n ? X.length / (C * n) : 0));
  const gW = new Float32Array(C * D), gb = new Float32Array(C);
  const logits = new Float32Array(C);

  for (let epoch = 1; epoch <= opts.epochs; epoch++) {
    gW.fill(0);
    gb.fill(0);
    let total = 0;
    for (let i = 0; i < X.length; i++) {
      const { idx, val } = X[i];
      for (let c = 0; c < C; c++) {
        let s = b[c];
        const row = c * D;
        for (let k = 0; k < idx.length; k++) s += W[row + idx[k]] * val[k];
        logits[c] = s;
      }
      const p = softmax(logits);
      const w = classWeight[y[i]];
      total += w;
      for (let c = 0; c < C; c++) {
        const e = (p[c] - (c === y[i] ? 1 : 0)) * w;
        if (Math.abs(e) < 1e-7) continue;
        gb[c] += e;
        const row = c * D;
        for (let k = 0; k < idx.length; k++) gW[row + idx[k]] += e * val[k];
      }
    }
    // Adam, with a short warm-up
    const lr = opts.lr * Math.min(1, epoch / 20);
    const c1 = 1 - 0.9 ** epoch, c2 = 1 - 0.999 ** epoch;
    for (let j = 0; j < W.length; j++) {
      const g = gW[j] / total + opts.l2 * W[j];
      mW[j] = 0.9 * mW[j] + 0.1 * g;
      vW[j] = 0.999 * vW[j] + 0.001 * g * g;
      W[j] -= (lr * (mW[j] / c1)) / (Math.sqrt(vW[j] / c2) + 1e-8);
    }
    for (let c = 0; c < C; c++) {
      const g = gb[c] / total;
      mb[c] = 0.9 * mb[c] + 0.1 * g;
      vb[c] = 0.999 * vb[c] + 0.001 * g * g;
      b[c] -= (lr * (mb[c] / c1)) / (Math.sqrt(vb[c] / c2) + 1e-8);
    }
  }
  return new SoftmaxClassifier([...INTENTS], W, b);
}

// ---- Fine-tuning the embedding adapter (inverse cloze task) -----------------------------------------------
//
// A sentence is taken out of a project's (or job's, certificate's...) description and used as a pretend
// question; the adapter learns to map it onto the rest of that description rather than onto any other
// piece. Doc vectors stay as the base model makes them; only the question side is transformed.

interface IctExample {
  q: Float32Array;
  doc: number;
  /** The doc's vector without this sentence */
  pos: Float32Array;
}

function ictExamples(docs: Doc[], model: EmbeddingModel) {
  const examples: IctExample[] = [];
  const docSums = docs.map((d) => embedSum(model, `${d.title}. ${d.text}`).sum);
  docs.forEach((d, di) => {
    const sentences = d.text.split(/(?<=[.!?])\s+/).filter((s) => contentWords(s).length >= 5 && !/^(Built with|Technologies|Coursework|Achievements|Examples)\b/.test(s));
    if (sentences.length < 2) return;
    for (const s of sentences) {
      const q = embed(model, s);
      if (!q) continue;
      const sent = embedSum(model, s).sum;
      const pos = new Float32Array(model.dims);
      for (let k = 0; k < model.dims; k++) pos[k] = docSums[di][k] - sent[k];
      examples.push({ q, doc: di, pos: normalize(pos) });
    }
  });
  return examples;
}

function transform(W: Float32Array | null, q: Float32Array) {
  if (!W) return q;
  const n = q.length;
  const z = new Float32Array(n);
  for (let r = 0; r < n; r++) {
    let s = 0;
    for (let c = 0; c < n; c++) s += W[r * n + c] * q[c];
    z[r] = s;
  }
  return normalize(z);
}

function retrievalMetrics(W: Float32Array | null, examples: IctExample[], docVecs: Float32Array[]) {
  let top1 = 0, top3 = 0, mrr = 0;
  for (const ex of examples) {
    const z = transform(W, ex.q);
    const score = (v: Float32Array) => v.reduce((s, x, i) => s + x * z[i], 0);
    const target = score(ex.pos);
    let rank = 1;
    docVecs.forEach((v, i) => {
      if (i !== ex.doc && score(v) > target) rank++;
    });
    if (rank === 1) top1++;
    if (rank <= 3) top3++;
    mrr += 1 / rank;
  }
  const n = Math.max(1, examples.length);
  return { top1: top1 / n, top3: top3 / n, mrr: mrr / n };
}

/** Trains the adapter; with `val`, keeps the epoch that does best on it (early stopping) */
function fineTuneAdapter(train: IctExample[], docVecs: Float32Array[], dims: number, opts: Hyper["adapter"], seed: number, val?: IctExample[]) {
  const random = rng(seed);
  const W = new Float32Array(dims * dims);
  for (let i = 0; i < dims; i++) W[i * dims + i] = 1;
  const m = new Float32Array(W.length), v = new Float32Array(W.length), g = new Float32Array(W.length);
  const u = new Float32Array(dims), gz = new Float32Array(dims), gu = new Float32Array(dims);
  const logits = new Float32Array(docVecs.length);
  let step = 0;
  let best = { mrr: val ? retrievalMetrics(W, val, docVecs).mrr : 0, epoch: 0, W: W.slice() };

  for (let epoch = 1; epoch <= opts.epochs; epoch++) {
    const order = train.map((_, i) => i).sort(() => random() - 0.5);
    for (let start = 0; start < order.length; start += opts.batch) {
      g.fill(0);
      const batch = order.slice(start, start + opts.batch);
      for (const i of batch) {
        const ex = train[i];
        let norm = 0;
        for (let r = 0; r < dims; r++) {
          let s = 0;
          for (let c = 0; c < dims; c++) s += W[r * dims + c] * ex.q[c];
          u[r] = s;
          norm += s * s;
        }
        norm = Math.sqrt(norm) || 1;
        const vec = (j: number) => (j === ex.doc ? ex.pos : docVecs[j]);
        for (let j = 0; j < docVecs.length; j++) {
          const d = vec(j);
          let s = 0;
          for (let k = 0; k < dims; k++) s += (u[k] / norm) * d[k];
          logits[j] = s / opts.tau;
        }
        const p = softmax(logits);
        // dL/dz = (sum_j p_j d_j - d_pos) / tau, then through the normalisation
        gz.fill(0);
        for (let j = 0; j < docVecs.length; j++) {
          const w = p[j] - (j === ex.doc ? 1 : 0);
          if (Math.abs(w) < 1e-6) continue;
          const d = vec(j);
          for (let k = 0; k < dims; k++) gz[k] += (w * d[k]) / opts.tau;
        }
        let zg = 0;
        for (let k = 0; k < dims; k++) zg += (u[k] / norm) * gz[k];
        for (let k = 0; k < dims; k++) gu[k] = (gz[k] - (u[k] / norm) * zg) / norm;
        for (let r = 0; r < dims; r++) {
          if (gu[r] === 0) continue;
          for (let c = 0; c < dims; c++) g[r * dims + c] += gu[r] * ex.q[c];
        }
      }
      step++;
      const c1 = 1 - 0.9 ** step, c2 = 1 - 0.999 ** step;
      for (let j = 0; j < W.length; j++) {
        const identity = Math.floor(j / dims) === j % dims ? 1 : 0;
        const grad = g[j] / batch.length + opts.l2 * (W[j] - identity);
        m[j] = 0.9 * m[j] + 0.1 * grad;
        v[j] = 0.999 * v[j] + 0.001 * grad * grad;
        W[j] -= (opts.lr * (m[j] / c1)) / (Math.sqrt(v[j] / c2) + 1e-8);
      }
    }
    if (val) {
      const mrr = retrievalMetrics(W, val, docVecs).mrr;
      if (mrr > best.mrr) best = { mrr, epoch, W: W.slice() };
    }
  }
  return val ? best : { mrr: 0, epoch: opts.epochs, W };
}

// ---- The dataset ----------------------------------------------------------------------------------------

interface Example {
  text: string;
  label: number;
  /** The written example it came from: variants of one example always land in the same fold */
  group: number;
}

const OPENERS = ["", "", "can you tell me ", "i want to know ", "quick question, ", "hi, ", "hello, ", "may i know ", "please tell me ", "i'd like to know "];
const CLOSERS = ["", "", "?", "?", " please", " po", " thanks"];
const SMALL_TALK = new Set(["greeting", "thanks", "goodbye"]);

/** A plausible typo in one longer word: two letters swapped, or one dropped */
function typo(text: string, random: () => number) {
  const words = text.split(" ");
  const long = words.map((w, i) => [w, i] as const).filter(([w]) => w.length >= 5 && /^[a-z]+$/i.test(w));
  if (!long.length) return text;
  const [w, i] = long[Math.floor(random() * long.length)];
  const at = 1 + Math.floor(random() * (w.length - 2));
  words[i] = random() < 0.5 ? w.slice(0, at) + w[at + 1] + w[at] + w.slice(at + 2) : w.slice(0, at) + w.slice(at + 1);
  return words.join(" ");
}

/** "does Cristan know Flutter?" -> "do you know Flutter?", "his projects" -> "your projects" */
const SECOND_PERSON: [RegExp, string][] = [
  [/\bcristan'?s\b/gi, "your"],
  [/\b(does|has|is|was|did|can|could|will|would) (cristan|he)\b/gi, "$1 you"],
  [/\b(cristan|he) (is|was)\b/gi, "you $2"],
  [/\b(cristan|he) has\b/gi, "you have"],
  [/\bhe's\b/gi, "you're"],
  [/\bhimself\b/gi, "yourself"],
  [/\bhis\b/gi, "your"],
  [/\b(him|he|cristan)\b/gi, "you"],
];
const VERB_FIX: Record<string, string> = { does: "do", has: "have", is: "are", was: "were" };
export function toSecondPerson(text: string) {
  let out = text;
  for (const [pattern, to] of SECOND_PERSON) out = out.replace(pattern, to);
  return out.replace(/\b(does|has|is|was) you\b/gi, (_, verb: string) => `${VERB_FIX[verb.toLowerCase()]} you`);
}

function buildExamples(knowledge: Knowledge, entities: EntityIndex, augment: number) {
  const random = rng(14);
  const choose = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const fills: Record<string, string[]> = {
    project: knowledge.projects.map((p) => p.title),
    tech: [...entities.techNames.values()],
    company: knowledge.experience.map((w) => w.company).filter((c) => !/self/i.test(c)),
    school: knowledge.education.map((e) => e.school),
    cert: knowledge.certificates.map((c) => c.title),
  };
  const labels = [...INTENTS];
  const examples: Example[] = [];
  let written = 0;
  for (const intent of labels) {
    for (const written3rd of [...TRAINING[intent], ...(MORE_TRAINING[intent] ?? [])]) {
      // The chat speaks as Cristan, so visitors ask "do you know Flutter?" as often as "does Cristan know Flutter?"
      const second = toSecondPerson(written3rd);
      for (const template of second === written3rd ? [written3rd] : [written3rd, second]) {
      const group = written;
      const slot = /\{(project|tech|company|school|cert)\}/.exec(template)?.[1];
      const seen = new Set<string>();
      const base = slot && fills[slot].length ? 4 : 1;
      for (let n = 0; n < base * (1 + augment); n++) {
        let text = slot ? template.replace(`{${slot}}`, choose(fills[slot])) : template;
        if (n >= base) {
          // Augmented copies: an opener / closer (not for "hi" and "thanks"), and sometimes a typo
          if (!SMALL_TALK.has(intent) && random() < 0.6) text = choose(OPENERS) + text;
          text += choose(CLOSERS);
          if (random() < 0.4) text = typo(text, random);
        }
        if (random() < 0.3) text = text.toLowerCase();
        const masked = EntityIndex.mask(text, entities.find(text));
        if (seen.has(masked)) continue;
        seen.add(masked);
        examples.push({ text: masked, label: labels.indexOf(intent), group });
      }
      }
      written++;
    }
  }
  return { examples, written };
}

// ---- Cross-validation -------------------------------------------------------------------------------------

const FOLDS = 5;
const foldOf = (group: number) => ((group * 2654435761) >>> 0) % FOLDS;

function crossValidate(examples: Example[], fit: (train: Example[]) => (text: string) => Float32Array) {
  const oof = new Array<Float32Array>(examples.length);
  for (let f = 0; f < FOLDS; f++) {
    const predict = fit(examples.filter((e) => foldOf(e.group) !== f));
    examples.forEach((e, i) => {
      if (foldOf(e.group) === f) oof[i] = predict(e.text);
    });
  }
  return oof;
}
const argmax = (p: ArrayLike<number>) => {
  let best = 0;
  for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
  return best;
};
const accuracy = (examples: Example[], probs: ArrayLike<number>[]) => examples.filter((e, i) => argmax(probs[i]) === e.label).length / examples.length;

// ---- The run --------------------------------------------------------------------------------------------

function main() {
  const hyper = loadHyper();

  // 1. Knowledge
  const snapshot = JSON.parse(readFileSync(join(root, "src", "data", "content-snapshot.json"), "utf8"));
  const profile: Profile = JSON.parse(readFileSync(join(root, "src", "data", "chatbot", "profile.json"), "utf8"));
  const knowledge: Knowledge = buildKnowledge(snapshot, profile);
  const docs = buildDocs(knowledge);
  const model = loadBaseModel();
  // Name words that are everyday English: whole words in the base model's vocabulary
  const nameWords = [...knowledge.projects.map((p) => p.title), ...knowledge.certificates.map((c) => c.title)].flatMap(rawWords);
  knowledge.commonWords = [...new Set(nameWords.filter((w) => model.vocab.has(w) && w.length >= 4))].sort();
  const entities = new EntityIndex(knowledge);
  say(`# Chatbot training report`);
  say();
  say(`Content: ${knowledge.projects.length} projects, ${knowledge.certificates.length} certificates, ${knowledge.experience.length} jobs, ${knowledge.education.length} schools, ${knowledge.skills.length} skill groups, ${entities.techNames.size} technologies, ${docs.length} searchable pieces.`);

  // 2. Dataset
  const { examples, written } = buildExamples(knowledge, entities, 2);
  const texts = examples.map((e) => e.text);
  const y = examples.map((e) => e.label);
  const extraWords = [...new Set(docs.flatMap((d) => rawWords(`${d.title} ${d.text}`)))];
  say(`Training data: ${written} written examples across ${INTENTS.length} intents; ${examples.length} after filling in names and augmenting (typos, openers).`);

  const embCache = new Map<string, Float32Array>();
  const embOf = (t: string) => {
    let v = embCache.get(t);
    if (!v) embCache.set(t, (v = embed(model, t) ?? new Float32Array(model.dims)));
    return v;
  };
  const fitTfidf = (train: Example[], h: Hyper["tfidf"]) => {
    const vec = new TfidfVectorizer(TfidfVectorizer.fit(train.map((e) => e.text), extraWords, h.minCount));
    const clf = trainSoftmax(train.map((e) => fromMap(vec.transform(e.text))), train.map((e) => e.label), INTENTS.length, vec.size, h);
    return (text: string) => clf.probabilities(vec.transform(text));
  };
  const fitEmbedding = (train: Example[], h: Hyper["embedding"]) => {
    const clf = trainSoftmax(train.map((e) => fromDense(embOf(e.text))), train.map((e) => e.label), INTENTS.length, model.dims, h);
    return (text: string) => clf.probabilities(embOf(text));
  };

  // 3. Tuning (only with --tune): 5-fold cross-validation, grouped so no example's variants leak across folds
  if (TUNE) {
    const t0 = Date.now();
    say();
    say(`## Tuning (5-fold cross-validation)`);
    say();
    let bestTfidf = { acc: -1, h: hyper.tfidf, oof: [] as Float32Array[] };
    for (const minCount of [1, 2]) for (const l2 of [1e-5, 1e-4, 1e-3]) for (const epochs of [200, 400]) {
      const h = { ...hyper.tfidf, minCount, l2, epochs };
      const oof = crossValidate(examples, (train) => fitTfidf(train, h));
      const acc = accuracy(examples, oof);
      say(`- TF-IDF minCount=${minCount} l2=${l2} epochs=${epochs}: ${pct(acc)}`);
      if (acc > bestTfidf.acc) bestTfidf = { acc, h, oof };
    }
    let bestEmb = { acc: -1, h: hyper.embedding, oof: [] as Float32Array[] };
    for (const l2 of [1e-6, 1e-5, 1e-4]) for (const epochs of [300, 600]) {
      const h = { ...hyper.embedding, l2, epochs };
      const oof = crossValidate(examples, (train) => fitEmbedding(train, h));
      const acc = accuracy(examples, oof);
      say(`- Embeddings l2=${l2} epochs=${epochs}: ${pct(acc)}`);
      if (acc > bestEmb.acc) bestEmb = { acc, h, oof };
    }
    let bestWeight = { acc: -1, w: hyper.tfidfWeight };
    for (const w of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const mixed = examples.map((_, i) => Array.from(bestTfidf.oof[i], (p, c) => w * p + (1 - w) * bestEmb.oof[i][c]));
      const acc = accuracy(examples, mixed);
      say(`- Combined, TF-IDF weight ${w}: ${pct(acc)}`);
      if (acc > bestWeight.acc) bestWeight = { acc, w };
    }

    // Adapter: a validation split inside the training sentences (the held-out ones stay untouched)
    const docVecs = docs.map((d) => embed(model, `${d.title}. ${d.text}`) ?? new Float32Array(model.dims));
    const ict = ictExamples(docs, model).filter((_, i) => i % 5 !== 0);
    const fit = ict.filter((_, i) => i % 4 !== 0);
    const val = ict.filter((_, i) => i % 4 === 0);
    let bestAdapter = { mrr: -1, h: hyper.adapter };
    for (const lr of [1e-3, 2e-3, 5e-3]) for (const l2 of [1e-4, 1e-3, 1e-2]) {
      const h = { ...hyper.adapter, lr, l2, epochs: 30 };
      const r = fineTuneAdapter(fit, docVecs, model.dims, h, 7, val);
      say(`- Adapter lr=${lr} l2=${l2}: validation MRR ${r.mrr.toFixed(3)}, best at epoch ${r.epoch}`);
      if (r.mrr > bestAdapter.mrr) bestAdapter = { mrr: r.mrr, h: { ...h, epochs: Math.max(1, r.epoch) } };
    }

    Object.assign(hyper, { tfidf: bestTfidf.h, embedding: bestEmb.h, tfidfWeight: bestWeight.w, adapter: bestAdapter.h });
    hyper.tuned = { at: new Date().toISOString(), cv: { tfidf: bestTfidf.acc, embedding: bestEmb.acc, combined: bestWeight.acc, adapterValMrr: bestAdapter.mrr } };
    writeFileSync(HYPER_FILE, `${JSON.stringify(hyper, null, 2)}\n`);
    say();
    say(`Chosen: TF-IDF ${JSON.stringify(hyper.tfidf)}, embeddings ${JSON.stringify(hyper.embedding)}, TF-IDF weight ${hyper.tfidfWeight}, adapter ${JSON.stringify(hyper.adapter)}. Tuning took ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
  }

  // 4. Final models, on all the training data
  const savedVectorizer = TfidfVectorizer.fit(texts, extraWords, hyper.tfidf.minCount);
  const vectorizer = new TfidfVectorizer(savedVectorizer);
  const tfidfClassifier = trainSoftmax(texts.map((t) => fromMap(vectorizer.transform(t))), y, INTENTS.length, vectorizer.size, hyper.tfidf);
  const embClassifier = trainSoftmax(texts.map((t) => fromDense(embOf(t))), y, INTENTS.length, model.dims, hyper.embedding);

  const docVecs = docs.map((d) => embed(model, `${d.title}. ${d.text}`) ?? new Float32Array(model.dims));
  const ict = ictExamples(docs, model);
  const ictTrain = ict.filter((_, i) => i % 5 !== 0);
  const ictTest = ict.filter((_, i) => i % 5 === 0);
  const before = retrievalMetrics(null, ictTest, docVecs);
  const adapter = fineTuneAdapter(ictTrain, docVecs, model.dims, hyper.adapter, 7);
  const packedAdapter = packMatrix(adapter.W, model.dims, model.dims);
  const after = retrievalMetrics(unpackMatrix(packedAdapter), ictTest, docVecs);
  const keepAdapter = after.mrr > before.mrr + 0.005;

  // 5. Evaluation
  const version = new Date().toISOString();
  const browserBundle: BrowserBundle = { version, knowledge, vectorizer: savedVectorizer, classifier: SoftmaxClassifier.load(tfidfClassifier.save()).save(), threshold: 0.42 };
  const serverBundle: ServerBundle = { version, classifier: embClassifier.save(), adapter: keepAdapter ? packedAdapter : null, tfidfWeight: hyper.tfidfWeight, threshold: 0.3 };
  const browser = browserBot(browserBundle);
  const server = serverBot(browserBundle, serverBundle, model);

  // Questions about a project, certificate or technology no longer on the site are skipped
  const names = new Set([...knowledge.projects.map((p) => p.title), ...knowledge.certificates.map((c) => c.title), ...entities.techNames.values(), ...knowledge.experience.map((w) => w.company)]);
  const applicable = (cases: Case[]) => cases.filter((t) => !t.expect?.includes(":") || names.has(t.expect.slice(t.expect.indexOf(":") + 1)));
  const sets = [
    ["Test (55, used while building)", applicable(TEST_SET)],
    ["Fresh (30, used once to find gaps)", applicable(FRESH_SET)],
    ["Holdout (40, written before the tuning round)", applicable(HOLDOUT_SET)],
    ["Final blind (30, scored once at the end)", applicable(FINAL_SET)],
  ] as const;

  say();
  say(`## Intent classifiers`);
  say();
  const trainAcc = (predict: (t: string) => Float32Array) => accuracy(examples, texts.map(predict));
  say(`Training accuracy: TF-IDF ${pct(trainAcc((t) => tfidfClassifier.probabilities(vectorizer.transform(t))))}, embeddings ${pct(trainAcc((t) => embClassifier.probabilities(embOf(t))))}.`);
  if (hyper.tuned) say(`Cross-validated, on examples each model hadn't seen: TF-IDF ${pct(hyper.tuned.cv.tfidf)}, embeddings ${pct(hyper.tuned.cv.embedding)}, combined ${pct(hyper.tuned.cv.combined)} (tuned ${hyper.tuned.at.slice(0, 10)}).`);
  say();
  say(`## Adapter fine-tuning (finding the right piece from a sentence it hasn't seen)`);
  say();
  say(`${ictTrain.length} training sentences, ${ictTest.length} held out, ${hyper.adapter.epochs} epochs.`);
  say();
  say(`| | Top-1 | Top-3 | MRR |`);
  say(`|---|---|---|---|`);
  say(`| Base model | ${pct(before.top1)} | ${pct(before.top3)} | ${before.mrr.toFixed(3)} |`);
  say(`| Fine-tuned | ${pct(after.top1)} | ${pct(after.top3)} | ${after.mrr.toFixed(3)} |`);
  say();
  say(keepAdapter ? "The fine-tuned adapter is used." : "The adapter didn't help enough, so the base model is used as is.");
  say();
  say(`## Whole bot on held-out questions`);
  say();
  say(`"Site" is what visitors get: the browser model, handing questions it's unsure about to the server.`);
  say();
  say(`| Question set | Site | Browser alone | Server alone |`);
  say(`|---|---|---|---|`);
  let gateRight = 0, gateTotal = 0;
  const misses: string[] = [];
  for (const [name, cases] of sets) {
    const site = scoreSite(browser, server, cases);
    gateRight += site.right;
    gateTotal += site.total;
    say(`| ${name} | ${site.right}/${site.total} | ${scoreEngine(browser, cases)}/${cases.length} | ${scoreEngine(server, cases)}/${cases.length} |`);
    for (const m of site.misses) misses.push(`- ${name.split(" ")[0]}: "${m.q}": expected ${m.expected}, got ${m.got}`);
  }
  const siteAccuracy = gateRight / Math.max(1, gateTotal);
  say();
  say(`Overall: ${gateRight}/${gateTotal} (${pct(siteAccuracy)}).`);
  if (misses.length) {
    say();
    say(`Misses:`);
    say();
    misses.forEach((m) => say(m));
  }

  const timer = Date.now();
  const all = sets.flatMap(([, c]) => c);
  for (const t of all) server.reply(t.q);
  say();
  say(`Server answer time: ${((Date.now() - timer) / all.length).toFixed(1)} ms per question. Training took ${((Date.now() - started) / 1000).toFixed(1)} s.`);

  // Quality gate: a broken model never replaces a working one
  if (siteAccuracy < QUALITY_FLOOR && !FORCE && existsSync(out("bot.json"))) {
    say();
    say(`QUALITY GATE: ${pct(siteAccuracy)} is below the ${pct(QUALITY_FLOOR)} floor, so the last good model files were kept. Check the misses above, or run with --force.`);
    console.warn(`Chatbot: kept the previous model (the new one scored ${pct(siteAccuracy)})`);
    writeFileSync(join(root, "scripts", "chatbot", "REPORT.md"), `${log.join("\n")}\n`);
    return;
  }

  const bot = JSON.stringify(browserBundle);
  const srv = JSON.stringify(serverBundle);
  writeFileSync(out("bot.json"), bot);
  writeFileSync(out("server.json"), srv);
  say();
  say(`Wrote public/chatbot/bot.json (${(bot.length / 1024).toFixed(0)} KB) and server.json (${(srv.length / 1024).toFixed(0)} KB).`);
  writeFileSync(join(root, "scripts", "chatbot", "REPORT.md"), `${log.join("\n")}\n`);
}

try {
  main();
} catch (error) {
  // A failed training run must not take the site down: keep the last trained files
  if (existsSync(out("bot.json")) && existsSync(out("server.json")) && !process.argv.includes("--strict")) {
    console.warn(`Chatbot training failed, keeping the last trained files: ${(error as Error).stack ?? error}`);
  } else {
    throw error;
  }
}
