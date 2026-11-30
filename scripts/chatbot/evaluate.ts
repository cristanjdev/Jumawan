/**
 * Scoring the chatbot on held-out questions, shared by training (train.ts), the tests (chatbot.test.ts)
 * and `npm run chatbot:eval`.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ChatEngine, Reply } from "../../src/lib/chatbot/engine";
import { browserBot, serverBot, type BrowserBundle, type ServerBundle } from "../../src/lib/chatbot/bot";
import { parseModel, type EmbeddingModel } from "../../src/lib/chatbot/embedder";

export interface Case {
  q: string;
  intent: string;
  /** "kind:Exact name", or "kind~pattern" for any title matching the pattern */
  expect?: string;
}

// A search that lands on the right kind of answer counts ("his freelance work" -> the freelance job)
const SEARCH_MEANS: Record<string, string[]> = {
  "search:experience": ["experience"],
  "search:education": ["education"],
  "search:certificate": ["certificates"],
  "search:skills": ["skills"],
  "search:profile": ["who"],
  "search:project": ["projects", "project_detail"],
};

export function judge(r: Reply, t: Case): boolean {
  if (!t.expect) return t.intent === "any" || r.intent === t.intent || !!SEARCH_MEANS[r.intent]?.includes(t.intent);
  const split = t.expect.search(/[:~]/);
  const [kind, name] = [t.expect.slice(0, split), t.expect.slice(split + 1)];
  if (t.expect[split] === "~") return !!r.cards?.length && r.cards.some((c, i) => i < 2 && new RegExp(name, "i").test(c.title));
  if (kind === "tech") return r.context.tech === name;
  if (kind === "project") return r.cards?.[0]?.title === name;
  if (kind === "certificate") return !!r.cards?.some((c) => c.title === name);
  return r.text.includes(name);
}

export interface Score {
  right: number;
  total: number;
  /** Answered right by the browser alone, or handed to the server and answered right there */
  misses: { q: string; expected: string; got: string }[];
}

/** How the site actually answers: the browser model, falling back to the server when it's unsure */
export function scoreSite(browser: ChatEngine, server: ChatEngine | null, cases: Case[]): Score {
  const misses: Score["misses"] = [];
  let right = 0;
  for (const t of cases) {
    const b = browser.reply(t.q);
    const r = !b.confident && server ? server.reply(t.q) : b;
    if (judge(r, t)) right++;
    else misses.push({ q: t.q, expected: t.expect ?? t.intent, got: `${r.intent}${r.cards?.[0] ? ` → ${r.cards[0].title}` : r.context.tech ? ` → ${r.context.tech}` : ""}` });
  }
  return { right, total: cases.length, misses };
}

export function scoreEngine(engine: ChatEngine, cases: Case[]): number {
  return cases.filter((t) => judge(engine.reply(t.q), t)).length;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const chatbotFile = (name: string) => join(root, "public", "chatbot", name);

export function loadBaseModel(): EmbeddingModel {
  const buf = readFileSync(chatbotFile("model.bin"));
  return parseModel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), readFileSync(chatbotFile("vocab.txt"), "utf8"));
}

/** The trained bots as saved in public/chatbot */
export function loadSavedBots(model = loadBaseModel()) {
  const bundle = JSON.parse(readFileSync(chatbotFile("bot.json"), "utf8")) as BrowserBundle;
  const server = JSON.parse(readFileSync(chatbotFile("server.json"), "utf8")) as ServerBundle;
  return { bundle, server, browser: browserBot(bundle), serverBot: serverBot(bundle, server, model) };
}

// `npm run chatbot:eval`: scores the saved models on every held-out set
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { TEST_SET, FRESH_SET, HOLDOUT_SET } = await import("./dataset");
  const { browser, serverBot: server } = loadSavedBots();
  for (const [name, cases] of [["test", TEST_SET], ["fresh", FRESH_SET], ["holdout", HOLDOUT_SET]] as const) {
    const site = scoreSite(browser, server, cases);
    console.log(`${name}: site ${site.right}/${site.total}, browser alone ${scoreEngine(browser, cases)}, server alone ${scoreEngine(server, cases)}`);
    for (const m of site.misses) console.log(`   ✗ "${m.q}" expected ${m.expected}, got ${m.got}`);
  }
}
