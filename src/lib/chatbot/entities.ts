/**
 * Finds the projects, technologies, workplaces, schools and certificates a question names, so the
 * answer can be about the right thing. Each mention is then replaced by a stand-in ("this project",
 * "this technology"...) before the question goes to the intent classifier, so the classifier learns
 * the question's shape ("tell me about ___") instead of memorising names.
 */
import type { Knowledge } from "./knowledge.js";
import { STOPWORDS, editDistance, normalizeText, rawWords } from "./text.js";

export type EntityKind = "project" | "tech" | "company" | "school" | "certificate";

export interface EntityHit {
  kind: EntityKind;
  /** Project / certificate / experience / education index, or the technology's display name */
  ref: number | string;
  score: number;
  start: number;
  end: number;
}

export const MASKS: Record<EntityKind, string> = {
  project: "this project",
  tech: "this technology",
  company: "this company",
  school: "this school",
  certificate: "this certificate",
};

interface Entry {
  kind: EntityKind;
  ref: number | string;
  phrases: string[][];
  /** Distinctive words of the name, and how many names share each one */
  keys: { word: string; owners: number }[];
  /** Share of `keys` a mention needs */
  need: number;
}

// Words too generic to identify a project or certificate on their own
const GENERIC = new Set(
  (
    "app apps application system systems management portal web website site mobile desktop online lite v1 v2 v3 the of and " +
    "for a an in at de project platform tool tools manager management service services smart school student students " +
    "university college level year 1st 2nd 3rd 4th sem semester high general national regional city center centre data " +
    "based simple my new old final version demo page pages dashboard admin api client server hub monitoring tracking " +
    "information info scanner network networking lab digital logic documentation portfolio personal first page " +
    "website philippines philippine cagayan oro misamis oriental mindanao"
  ).split(" "),
);

// Tech names that are also everyday words, or too vague to count as a technology
const TECH_EXCLUDE = new Set([
  "go", "real time", "realtime", "permissions", "suggestions", "recognition", "chatbot", "documentation", "qr codes",
  "launching", "c", "r", "expo", "swift", "data", "security", "gps", "rfid", "dart", "linux", "make", "room", "express",
]);
const TECH_ALIASES: Record<string, string[]> = {
  javascript: ["js"],
  typescript: ["ts"],
  postgresql: ["postgres", "psql"],
  react: ["reactjs"],
  nodejs: ["node"],
  mongodb: ["mongo"],
  tailwind: ["tailwindcss"],
  "google maps": ["gmaps"],
  csharp: ["c sharp"],
  python: ["py"],
};

const acronym = (words: string[]) => (words.length >= 3 ? words.map((w) => w[0]).join("") : "");

export class EntityIndex {
  private entries: Entry[] = [];
  /** Display names of every technology, by its normalised name */
  readonly techNames = new Map<string, string>();

  private common: Set<string>;

  constructor(k: Knowledge) {
    this.common = new Set(k.commonWords ?? []);
    const keyWords: string[][] = [];
    const add = (kind: EntityKind, ref: number | string, names: string[], need = 0.5) => {
      const phrases = names.map((n) => rawWords(n)).filter((p) => p.length > 0);
      keyWords.push([...new Set(phrases.flat().filter((w) => !GENERIC.has(w) && !STOPWORDS.has(w) && w.length >= 3 && !/^\d+(st|nd|rd|th)?$/.test(w)))]);
      this.entries.push({ kind, ref, phrases, keys: [], need });
    };

    k.projects.forEach((p, i) => add("project", i, [p.title, ...p.title.split(/\s+[—–-]\s+/).filter((s) => s !== p.title)]));
    k.certificates.forEach((c, i) => add("certificate", i, [c.title], 0.6));
    k.experience.forEach((w, i) => {
      if (!/self.?employed|freelance/i.test(w.company)) add("company", i, [w.company, acronym(rawWords(w.company))].filter(Boolean), 1);
    });
    k.education.forEach((e, i) => add("school", i, [e.school, acronym(rawWords(e.school))].filter(Boolean), 1));

    // Technologies: every name used anywhere on the site
    const tech = [
      ...k.projects.flatMap((p) => p.technologies),
      ...k.skills.flatMap((s) => s.skills),
      ...k.tools.map((t) => t.name),
      ...k.experience.flatMap((w) => w.technologies),
    ];
    for (const name of tech) {
      const norm = rawWords(name).join(" ");
      if (!norm || TECH_EXCLUDE.has(norm) || this.techNames.has(norm)) continue;
      this.techNames.set(norm, name);
    }
    for (const [norm, display] of this.techNames) {
      this.entries.push({ kind: "tech", ref: display, phrases: [norm.split(" "), ...(TECH_ALIASES[norm] ?? []).map((a) => a.split(" "))], keys: [], need: 1 });
    }

    // A word shared by a few names ("TopCIT", "LDCU") points to all of them; one shared by many, to none
    const owners = new Map<string, number>();
    for (const words of keyWords) for (const w of words) owners.set(w, (owners.get(w) ?? 0) + 1);
    const techWords = new Set([...this.techNames.keys()].flatMap((n) => n.split(" ")));
    keyWords.forEach((words, i) => {
      this.entries[i].keys = words.filter((w) => owners.get(w)! <= 3 && !techWords.has(w)).map((word) => ({ word, owners: owners.get(word)! }));
    });
  }

  /** Every name the question mentions, best first, without overlaps */
  find(question: string): EntityHit[] {
    const words = rawWords(question);
    const same = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && editDistance(a, b, 1) <= 1);
    const hits: EntityHit[] = [];

    for (const e of this.entries) {
      // The whole name, word for word
      let best: EntityHit | null = null;
      for (const phrase of e.phrases) {
        for (let i = 0; i + phrase.length <= words.length; i++) {
          if (phrase.every((w, j) => (e.kind === "tech" ? words[i + j] === w : same(words[i + j], w)))) {
            const hit = { kind: e.kind, ref: e.ref, score: 1 + phrase.length * 0.01, start: i, end: i + phrase.length };
            if (!best || hit.score > best.score) best = hit;
          }
        }
      }
      // Or enough of its distinctive words ("the clinic system" -> LDCU Clinic): half of them, or one
      // longer word that belongs to this name alone ("devfest")
      if (!best && e.keys.length) {
        const found = e.keys.map((key) => ({ key, at: words.findIndex((w) => same(w, key.word)) })).filter((f) => f.at >= 0);
        // Everyday words ("programming", "clinic") only count when the whole name is there
        const rare = found.filter((f) => !this.common.has(f.key.word));
        const enough =
          (rare.length > 0 && (found.length >= Math.ceil(e.keys.length * e.need) || rare.some((f) => f.key.owners === 1 && f.key.word.length >= 5))) ||
          (found.length === e.keys.length && e.keys.length >= 2);
        if (found.length && enough) {
          const shared = Math.min(...found.map((f) => f.key.owners));
          const at = found.map((f) => f.at);
          best = { kind: e.kind, ref: e.ref, score: 0.5 + 0.4 * (found.length / e.keys.length) - 0.1 * (shared - 1), start: Math.min(...at), end: Math.max(...at) + 1 };
        }
      }
      if (best) hits.push(best);
    }

    hits.sort((a, b) => b.score - a.score || b.end - b.start - (a.end - a.start) || a.start - b.start);
    const taken: EntityHit[] = [];
    for (const hit of hits) {
      // Names found at exactly the same words are all kept ("TopCIT" -> three certificates; "Liceo" -> the
      // school and the internship); a shorter name inside a longer one is dropped
      const clash = taken.some((t) => hit.start < t.end && t.start < hit.end && !(t.start === hit.start && t.end === hit.end));
      if (!clash) taken.push(hit);
    }
    return taken;
  }

  /** The question with each mention replaced by its stand-in */
  static mask(question: string, hits: EntityHit[]): string {
    const words = rawWords(question);
    const replaced: string[] = [];
    for (let i = 0; i < words.length; ) {
      const hit = hits.find((h) => h.start === i);
      if (hit) {
        replaced.push(MASKS[hit.kind]);
        i = hit.end;
      } else {
        replaced.push(words[i]);
        i++;
      }
    }
    return replaced.join(" ");
  }
}

/** True when the technology's name matches one in the list ("Next.js" and "nextjs" match) */
export const sameTech = (a: string, b: string) => normalizeText(a).replace(/[^a-z0-9]/g, "") === normalizeText(b).replace(/[^a-z0-9]/g, "");
