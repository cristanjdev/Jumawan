/**
 * Puts the trained pieces together into a working chatbot:
 *  - browserBot: TF-IDF intent classifier + keyword search. About 100 KB, answers instantly in the page.
 *  - serverBot: adds the embedding model (potion-base-8M), its fine-tuned adapter and a second intent
 *    classifier trained on embeddings. Runs in the Vercel function (api/chat.ts), for questions the
 *    browser model isn't sure about.
 * The files they load are written by scripts/chatbot/train.ts at build time.
 */
import { ChatEngine, type IntentModel } from "./engine.js";
import { buildDocs, type Knowledge } from "./knowledge.js";
import { SoftmaxClassifier, TfidfVectorizer, unpackMatrix, type PackedMatrix, type SavedClassifier, type SavedVectorizer } from "./models.js";
import { Bm25Index, DenseIndex, HybridSearcher, KeywordSearcher } from "./retrieval.js";
import { embed, type EmbeddingModel } from "./embedder.js";

/** public/chatbot/bot.json: everything the browser needs */
export interface BrowserBundle {
  version: string;
  knowledge: Knowledge;
  vectorizer: SavedVectorizer;
  classifier: SavedClassifier;
  threshold: number;
}

/** public/chatbot/server.json: the server's extra models */
export interface ServerBundle {
  version: string;
  classifier: SavedClassifier;
  adapter: PackedMatrix | null;
  /** How much the TF-IDF classifier counts next to the embedding one (0..1) */
  tfidfWeight: number;
  threshold: number;
}

const ranked = (labels: string[], p: Float32Array) => labels.map((label, i) => ({ label, p: p[i] })).sort((a, b) => b.p - a.p);

export function tfidfIntentModel(vectorizer: TfidfVectorizer, classifier: SoftmaxClassifier): IntentModel {
  return { predict: (text) => ranked(classifier.labels, classifier.probabilities(vectorizer.transform(text))) };
}

export function embeddingIntentModel(model: EmbeddingModel, classifier: SoftmaxClassifier): IntentModel {
  return {
    predict: (text) => {
      const v = embed(model, text) ?? new Float32Array(model.dims);
      return ranked(classifier.labels, classifier.probabilities(v));
    },
  };
}

/** Averages two classifiers' probabilities */
export function ensemble(a: IntentModel, b: IntentModel, weightA: number): IntentModel {
  return {
    predict: (text) => {
      const pa = new Map(a.predict(text).map((r) => [r.label, r.p]));
      return b
        .predict(text)
        .map((r) => ({ label: r.label, p: weightA * (pa.get(r.label) ?? 0) + (1 - weightA) * r.p }))
        .sort((x, y) => y.p - x.p);
    },
  };
}

export function browserBot(bundle: BrowserBundle): ChatEngine {
  const docs = buildDocs(bundle.knowledge);
  const intents = tfidfIntentModel(new TfidfVectorizer(bundle.vectorizer), SoftmaxClassifier.load(bundle.classifier));
  return new ChatEngine(bundle.knowledge, intents, new KeywordSearcher(new Bm25Index(docs), bundle.threshold), docs);
}

export function serverBot(bundle: BrowserBundle, server: ServerBundle, model: EmbeddingModel): ChatEngine {
  const docs = buildDocs(bundle.knowledge);
  const tfidf = tfidfIntentModel(new TfidfVectorizer(bundle.vectorizer), SoftmaxClassifier.load(bundle.classifier));
  const dense = embeddingIntentModel(model, SoftmaxClassifier.load(server.classifier));
  const adapter = server.adapter ? unpackMatrix(server.adapter) : null;
  const searcher = new HybridSearcher(new DenseIndex(docs, model, adapter), new Bm25Index(docs), docs, server.threshold);
  return new ChatEngine(bundle.knowledge, ensemble(tfidf, dense, server.tfidfWeight), searcher, docs);
}
