/**
 * The chatbot's base model: potion-base-8M (Model2Vec, MIT licence, minishlab/potion-base-8M), a static
 * embedding model. Each of its 29,528 word pieces has a fixed 256-number vector; a sentence's embedding is
 * the average of its pieces' vectors. No neural network runs at question time, so it needs no ML runtime
 * and answers in well under a millisecond, which is what lets it run on Vercel's free plan.
 *
 * public/chatbot/model.bin (written by scripts/chatbot/convert-model.ts) holds the vectors as 8-bit
 * integers with one scale per row:
 *   "CJE1" | rows: uint32 | dims: uint32 | scales: float32[rows] | weights: int8[rows * dims]
 * public/chatbot/vocab.txt lists the word pieces, one per line, in id order.
 * Only relative imports here: the Vercel function in api/ imports this file too.
 */

export interface EmbeddingModel {
  rows: number;
  dims: number;
  scales: Float32Array;
  weights: Int8Array;
  vocab: Map<string, number>;
}

const MAGIC = "CJE1";
const HEADER_BYTES = 12;

export function parseModel(buffer: ArrayBuffer, vocabText: string): EmbeddingModel {
  const header = new DataView(buffer, 0, HEADER_BYTES);
  const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
  if (magic !== MAGIC) throw new Error("Not a chatbot model file");
  const rows = header.getUint32(4, true);
  const dims = header.getUint32(8, true);
  const scales = new Float32Array(buffer, HEADER_BYTES, rows);
  const weights = new Int8Array(buffer, HEADER_BYTES + rows * 4, rows * dims);

  const tokens = vocabText.split("\n");
  const vocab = new Map<string, number>();
  for (let id = 0; id < rows; id++) vocab.set(tokens[id], id);
  return { rows, dims, scales, weights, vocab };
}

// ---- Tokenizer: the BERT uncased WordPiece tokenizer the model was trained with ---------------------

const isPunctuation = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  if ((cp >= 33 && cp <= 47) || (cp >= 58 && cp <= 64) || (cp >= 91 && cp <= 96) || (cp >= 123 && cp <= 126)) return true;
  return /\p{P}/u.test(ch);
};
const isCjk = (cp: number) =>
  (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2a6df) ||
  (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f);

/** Lower-cased words and punctuation marks, the way BERT's basic tokenizer splits text */
export function basicTokens(text: string): string[] {
  let cleaned = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0 || cp === 0xfffd || (/\p{Cc}|\p{Cf}/u.test(ch) && !/[\t\n\r]/.test(ch))) continue;
    if (/\s/.test(ch)) cleaned += " ";
    else if (isCjk(cp)) cleaned += ` ${ch} `;
    else cleaned += ch;
  }
  // Lower case and drop accents ("Liceo" and "Líceo" read the same)
  cleaned = cleaned.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");

  const out: string[] = [];
  for (const word of cleaned.split(" ")) {
    let current = "";
    for (const ch of word) {
      if (isPunctuation(ch)) {
        if (current) out.push(current);
        out.push(ch);
        current = "";
      } else {
        current += ch;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

/** Word-piece ids for a text (pieces the vocabulary doesn't have are left out) */
export function tokenize(model: EmbeddingModel, text: string): number[] {
  const ids: number[] = [];
  for (const word of basicTokens(text)) {
    if (word.length > 100) continue;
    const pieces: number[] = [];
    let start = 0;
    let ok = true;
    while (start < word.length) {
      let end = word.length;
      let found = -1;
      while (start < end) {
        const piece = (start > 0 ? "##" : "") + word.slice(start, end);
        const id = model.vocab.get(piece);
        if (id !== undefined) {
          found = id;
          break;
        }
        end--;
      }
      if (found < 0) {
        ok = false;
        break;
      }
      pieces.push(found);
      start = end;
    }
    if (ok) ids.push(...pieces);
  }
  return ids;
}

/** The sum of the text's word-piece vectors (before normalising), and how many there were */
export function embedSum(model: EmbeddingModel, text: string): { sum: Float32Array; count: number } {
  const ids = tokenize(model, text);
  const { dims, scales, weights } = model;
  const sum = new Float32Array(dims);
  for (const id of ids) {
    const scale = scales[id];
    const offset = id * dims;
    for (let d = 0; d < dims; d++) sum[d] += weights[offset + d] * scale;
  }
  return { sum, count: ids.length };
}

/** The text's embedding (unit length), or null when none of its words are known */
export function embed(model: EmbeddingModel, text: string): Float32Array | null {
  const { sum, count } = embedSum(model, text);
  return count === 0 ? null : normalize(sum);
}

export function normalize(v: Float32Array): Float32Array {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

export function dot(a: Float32Array, b: Float32Array, bOffset = 0): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[bOffset + i];
  return s;
}
