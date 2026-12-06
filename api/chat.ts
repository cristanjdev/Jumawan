/**
 * POST /api/chat: the portfolio chatbot's server side (a Vercel Function, free plan).
 *
 * 1. Gemini (Google's free tier, src/lib/chatbot/gemini.ts) writes the answer from the portfolio, with the
 *    recent conversation for follow-ups. Needs GEMINI_API_KEY. The model and its backup are chosen in the
 *    admin's Chatbot page (src/lib/chatbot/model-config.ts reads them from Convex, at most once a minute);
 *    GEMINI_MODEL / GEMINI_FALLBACK_MODEL are used when nothing was chosen or Convex can't be reached.
 *    If Google retires a model, the next one answers and I get an email to pick a new one.
 * 2. If Gemini isn't set up, is out of free quota, or fails, my own trained model answers instead: the
 *    embedding model (potion-base-8M) with its fine-tuned adapter and an ensemble intent classifier, all
 *    in plain TypeScript, about 1 ms.
 *
 * The model files are this deployment's own static files (public/chatbot/), loaded once per instance.
 * Nothing is stored about the questions here (Convex is only read for the model choice).
 *
 *   request:  { "question": "What is it built with?", "context": { "projectId": "<id from an earlier reply>" },
 *               "history": [{ "role": "user" | "bot", "text": "..." }] }
 *   response: the Reply from src/lib/chatbot/engine.ts, plus "source": "gemini" or "server"
 *
 * Safeguards against spam and abuse:
 *  - same-site requests only, JSON only (so other sites can't post here without a CORS preflight, which
 *    this function doesn't answer), 8 KB bodies, 300-character questions, the last 8 messages of history
 *  - Vercel BotID (free basic level): questions must come from a real browser on the site, or get a 403.
 *    The page sets it up in src/main.tsx. Only checked on Vercel (it needs Vercel's request context).
 *  - src/lib/chatbot/limits.ts: 20 questions a minute per IP, plus daily Gemini caps per IP and for the
 *    whole site, counted in Upstash Redis when connected; past a Gemini cap the trained model answers.
 *  - the Vercel Firewall can rate-limit /api/chat before this function even runs (set in the dashboard).
 *  - src/lib/chatbot/alerts.ts emails me (at most once an hour) when any of the above catches spam.
 * Logs one line per question with the intent and timing, never the question or the IP.
 */
import { parseModel } from "../src/lib/chatbot/embedder.js";
import { serverBot, type BrowserBundle, type ServerBundle } from "../src/lib/chatbot/bot.js";
import type { ChatContext, ChatEngine } from "../src/lib/chatbot/engine.js";
import type { Knowledge } from "../src/lib/chatbot/knowledge.js";
import { askGemini, type Turn } from "../src/lib/chatbot/gemini.js";
import { hashIp, limitsFromEnv, memoryCounter } from "../src/lib/chatbot/limits.js";
import { alertSettingsFromEnv, reportSpam, reportUnusableModel, type SpamKind } from "../src/lib/chatbot/alerts.js";
import { chatModels, modelOrder } from "../src/lib/chatbot/model-config.js";
import { checkBotId } from "botid/server";
import { waitUntil } from "@vercel/functions";

const MAX_QUESTION = 300;
const MAX_BODY = 8192;
const MAX_HISTORY = 8;
const MAX_TURN = 600;

let loading: Promise<{ engine: ChatEngine; knowledge: Knowledge }> | null = null;

async function engineFor(origin: string): Promise<{ engine: ChatEngine; knowledge: Knowledge }> {
  if (!loading) {
    const get = async (path: string) => {
      const res = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return res;
    };
    loading = Promise.all([
      get("/chatbot/bot.json").then((r) => r.json() as Promise<BrowserBundle>),
      get("/chatbot/server.json").then((r) => r.json() as Promise<ServerBundle>),
      get("/chatbot/model.bin").then((r) => r.arrayBuffer()),
      get("/chatbot/vocab.txt").then((r) => r.text()),
    ]).then(([bot, server, model, vocab]) => ({ engine: serverBot(bot, server, parseModel(model, vocab)), knowledge: bot.knowledge }));
    // A failed load is tried again on the next request
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

// Used when Redis isn't connected or doesn't answer: counts per instance, best effort
const memory = memoryCounter();

/**
 * BotID's verdict: "bot" (blocked), "human", or "unchecked" (not on Vercel, e.g. local dev and tests, or the
 * check itself failed: then the visitor still gets an answer, from the trained model only).
 */
async function botVerdict(request: Request): Promise<"bot" | "human" | "unchecked"> {
  if (!process.env.VERCEL) return "unchecked";
  try {
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => (headers[key] = value));
    const verdict = await checkBotId({ advancedOptions: { headers } });
    return verdict.isBot ? "bot" : "human";
  } catch (error) {
    console.warn(JSON.stringify({ chat: "botid_failed", error: String(error) }));
    return "unchecked";
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

function sameSite(request: Request, url: URL) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname;
    return host === url.hostname || host === "localhost" || host === "127.0.0.1" || host.endsWith("cjjumawan.com");
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!sameSite(request, url)) return json({ error: "Not allowed" }, 403);

  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
  const ipHash = await hashIp(ip);
  const limits = limitsFromEnv(process.env, memory);
  // Counted, and emailed at most once an hour, after the reply has gone out
  const spam = (kind: SpamKind) => waitUntil(reportSpam(limits.counter, kind, ipHash, alertSettingsFromEnv(process.env)));
  if (await limits.tooFast(ipHash)) {
    spam("rate_limited");
    return json({ error: "Too many questions. Please wait a minute." }, 429, { "retry-after": "60" });
  }

  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({ error: "Send JSON" }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "Too long" }, 413);
  let body: { question?: unknown; context?: { projectId?: unknown; tech?: unknown }; history?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Expected JSON" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "Expected a JSON object" }, 400);
  const question = typeof body.question === "string" ? body.question.trim().slice(0, MAX_QUESTION) : "";
  if (!question) return json({ error: "Ask a question" }, 400);
  const context: ChatContext = {};
  if (typeof body.context?.projectId === "string") context.projectId = body.context.projectId.slice(0, 64);
  if (typeof body.context?.tech === "string") context.tech = body.context.tech.slice(0, 60);

  const history: Turn[] = (Array.isArray(body.history) ? body.history : [])
    .filter((t): t is Turn => !!t && (t.role === "user" || t.role === "bot") && typeof t.text === "string" && t.text.trim() !== "")
    .slice(-MAX_HISTORY)
    .map((t) => ({ role: t.role, text: t.text.slice(0, MAX_TURN) }));

  const bot = await botVerdict(request);
  if (bot === "bot") {
    spam("bot_blocked");
    console.log(JSON.stringify({ chat: "blocked_bot" }));
    return json({ error: "This chat only answers people using the website." }, 403);
  }

  const started = Date.now();
  try {
    const { engine, knowledge } = await engineFor(url.origin);
    const apiKey = process.env.GEMINI_API_KEY;
    // On Vercel, Gemini only answers visitors BotID has confirmed; the daily caps keep the free quota for everyone
    const verified = bot === "human" || !process.env.VERCEL;
    const allowance = apiKey && verified ? await limits.allowGemini(ipHash) : null;
    if (allowance === "ip_daily_cap" || allowance === "site_daily_cap") spam(allowance);
    const geminiAllowed = allowance === "ok";
    if (apiKey && !geminiAllowed) console.log(JSON.stringify({ chat: "gemini_skipped", reason: allowance ?? "botid" }));
    if (apiKey && geminiAllowed) {
      // Chosen in the admin's Chatbot page (read from Convex at most once a minute), else env, else defaults
      const models = await chatModels(process.env);
      const generated = await askGemini(knowledge, question, history, context, {
        apiKey,
        models: modelOrder(models),
        // A retired model: the next one answers now, and I get an email to pick a new one
        onUnusableModel: (model, status) => waitUntil(reportUnusableModel(limits.counter, model, status, alertSettingsFromEnv(process.env))),
      });
      if (generated) {
        console.log(JSON.stringify({ chat: "answered", intent: "gemini", model: models.model, from: models.source, ms: Date.now() - started }));
        return json({ ...generated, source: "gemini" });
      }
    }
    // No key, quota used up or an error: my own trained model answers
    const reply = engine.reply(question, context);
    console.log(JSON.stringify({ chat: "answered", intent: reply.intent, confidence: Number(reply.confidence.toFixed(2)), ms: Date.now() - started }));
    return json({ ...reply, source: "server" });
  } catch (error) {
    console.error("chat: couldn't load the model", error);
    return json({ error: "Just a moment, the chat is starting up. Please try again." }, 503);
  }
}

export function GET(): Response {
  return json({ ok: true, usage: "POST { question }" });
}
