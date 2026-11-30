/**
 * One-off: converts the downloaded potion-base-8M model (https://huggingface.co/minishlab/potion-base-8M,
 * MIT licence) into the compact files the chatbot loads. Its output is committed, so this only needs
 * running again to switch models.
 *
 *   npx tsx scripts/chatbot/convert-model.ts <folder with model.safetensors and tokenizer.json>
 *
 * Each 256-number row is stored as 8-bit integers with its own scale (29.5k rows: 30 MB -> 7.6 MB);
 * the script checks the result still gives the same embeddings as the full-precision model.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { embed, normalize, parseModel, tokenize } from "../../src/lib/chatbot/embedder";

const source = resolve(process.argv[2] ?? "");
const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "chatbot");

// safetensors: an 8-byte header length, a JSON header, then the raw tensor bytes
const file = readFileSync(join(source, "model.safetensors"));
const headerLength = Number(file.readBigUInt64LE(0));
const header = JSON.parse(file.subarray(8, 8 + headerLength).toString("utf8"));
const tensor = header.embeddings;
if (!tensor || tensor.dtype !== "F32") throw new Error("Expected an F32 'embeddings' tensor");
const [rows, dims] = tensor.shape as [number, number];
const start = 8 + headerLength + tensor.data_offsets[0];
const floats = new Float32Array(file.buffer.slice(file.byteOffset + start, file.byteOffset + start + rows * dims * 4));

// Word pieces in id order
const tokenizer = JSON.parse(readFileSync(join(source, "tokenizer.json"), "utf8"));
const vocabEntries = Object.entries(tokenizer.model.vocab as Record<string, number>);
if (vocabEntries.length !== rows) throw new Error(`Vocabulary has ${vocabEntries.length} entries, model has ${rows} rows`);
const vocab: string[] = new Array(rows);
for (const [token, id] of vocabEntries) vocab[id] = token;
if (vocab.some((t) => t === undefined || t.includes("\n"))) throw new Error("Unexpected vocabulary");

// 8-bit rows
const out = Buffer.alloc(12 + rows * 4 + rows * dims);
out.write("CJE1", 0, "ascii");
out.writeUInt32LE(rows, 4);
out.writeUInt32LE(dims, 8);
for (let r = 0; r < rows; r++) {
  let max = 0;
  for (let d = 0; d < dims; d++) max = Math.max(max, Math.abs(floats[r * dims + d]));
  const scale = max / 127 || 1;
  out.writeFloatLE(scale, 12 + r * 4);
  for (let d = 0; d < dims; d++) out.writeInt8(Math.round(floats[r * dims + d] / scale), 12 + rows * 4 + r * dims + d);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "model.bin"), out);
writeFileSync(join(outDir, "vocab.txt"), vocab.join("\n"));

// Check: 8-bit embeddings against full precision
const model = parseModel(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), vocab.join("\n"));
const full = (text: string) => {
  const ids = tokenize(model, text);
  const sum = new Float32Array(dims);
  for (const id of ids) for (let d = 0; d < dims; d++) sum[d] += floats[id * dims + d];
  return normalize(sum);
};
const samples = ["What projects did Cristan build with Laravel?", "Is he available for freelance work?", "LDCU Clinic appointment system"];
for (const text of samples) {
  const a = embed(model, text)!;
  const b = full(text);
  let cos = 0;
  for (let d = 0; d < dims; d++) cos += a[d] * b[d];
  console.log(`${cos.toFixed(5)}  ${text}  ->  ${tokenize(model, text).map((id) => vocab[id]).join(" ")}`);
}
console.log(`Wrote public/chatbot/model.bin (${(out.length / 1024 / 1024).toFixed(2)} MB, ${rows} x ${dims}) and vocab.txt`);
