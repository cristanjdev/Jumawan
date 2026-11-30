/**
 * Word handling shared by the in-browser model (TF-IDF + BM25) and the server: normalising, stemming and
 * fuzzy matching. Only relative imports in this folder: the Vercel function in api/ imports it too.
 */

// Tech names whose punctuation matters ("C#", "Next.js") become single words first
const TECH_SPELLINGS: [RegExp, string][] = [
  [/c\s*#/g, " csharp "],
  [/c\s*\+\+/g, " cpp "],
  [/(^|[^a-z0-9])\.net\b/g, "$1 dotnet "],
  [/\bnext\s*\.?\s*js\b/g, " nextjs "],
  [/\bnode\s*\.?\s*js\b/g, " nodejs "],
  [/\bexpress\s*\.?\s*js\b/g, " expressjs "],
  [/\bvue\s*\.?\s*js\b/g, " vuejs "],
  [/\breact\s+native\b/g, " reactnative "],
  [/\btailwind(\s*css)?\b/g, " tailwind "],
  [/\b(\w+)\.js\b/g, " $1js "],
];

export function normalizeText(text: string): string {
  let t = text.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
  t = t.replace(/[’‘`]/g, "'").replace(/[–—]/g, "-");
  for (const [pattern, replacement] of TECH_SPELLINGS) t = t.replace(pattern, replacement);
  return t;
}

export const STOPWORDS = new Set(
  (
    "a an the and or but if then so of to in on at by for with from into about as is are was were be been being am " +
    "do does did doing have has had having i me my mine you your yours he him his she her hers it its we our they them " +
    "their this that these those there here what which who whom whose when where why how can could would should will " +
    "shall may might must just also very really please pls tell show give let know any some all more most much many " +
    "s t don't im i'm it's he's what's whats u ur"
  ).split(" "),
);

/** A light English stemmer: enough to match "projects"/"project", "built"/"build", "certificates"/"certificate" */
export function stem(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  const irregular: Record<string, string> = { built: "build", made: "make", worked: "work", studied: "study", went: "go", did: "do" };
  if (irregular[word]) return irregular[word];
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("sses")) return word.slice(0, -2);
  if (word.endsWith("ing") && word.length > 5) return word.slice(0, -3);
  if (word.endsWith("ed") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("es") && /(ch|sh|x|z)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && !word.endsWith("is")) return word.slice(0, -1);
  return word;
}

/** Normalised words, stop words kept (the intent classifier needs "who", "where", "how many") */
export function rawWords(text: string): string[] {
  return normalizeText(text).match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [];
}

/** Stemmed content words, for search */
export function contentWords(text: string): string[] {
  return rawWords(text)
    .filter((w) => !STOPWORDS.has(w))
    .map(stem);
}

/** Stemmed words with question words kept, plus word pairs: the intent classifier's features */
export function intentFeatures(text: string): string[] {
  const words = rawWords(text).map(stem);
  const out = [...words];
  for (let i = 0; i + 1 < words.length; i++) out.push(`${words[i]}_${words[i + 1]}`);
  return out;
}

/** Edit distance, stopping early once it passes `max` */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Replaces misspelt words with the closest known word ("experiance" -> "experience") */
export function correctSpelling(words: string[], known: Set<string>): string[] {
  return words.map((w) => {
    if (known.has(w) || w.length < 4 || /\d/.test(w)) return w;
    const max = w.length >= 7 ? 2 : 1;
    let best = w;
    let bestDistance = max + 1;
    for (const candidate of known) {
      if (candidate.includes("_") || Math.abs(candidate.length - w.length) > max) continue;
      const d = editDistance(w, candidate, max);
      if (d < bestDistance) {
        bestDistance = d;
        best = candidate;
      }
    }
    return best;
  });
}

/** A small deterministic hash, used to pick reply wording */
export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
