/**
 * POST /api/chat: the portfolio chatbot's server model (a Vercel Function, free plan).
 *
 * The browser answers most questions itself; it sends here the ones its small model isn't sure about.
 * This one adds the embedding model (potion-base-8M, 7.3 MB) with its fine-tuned adapter and a second
 * intent classifier, all running in plain TypeScript: no paid AI service, and an answer takes about 1 ms.
 *
 * The model files are this deployment's own static files (public/chatbot/), loaded once per instance.
 * No Convex, no database: nothing is stored about the questions.
 *
 *   request:  { "question": "What is it built with?", "context": { "projectId": "<id from an earlier reply>" } }
 *   response: the Reply from src/lib/chatbot/engine.ts, plus "source": "server"
 *
 * Safeguards: same-site requests only, JSON only (so other sites can't post here without a CORS
 * preflight, which this function doesn't answer), 2 KB bodies, 300-character questions, 20 questions a
 * minute per visitor per instance. Logs one line per question with the intent and timing, never the
 * question itself.
 */
import { parseModel } from "../src/lib/chatbot/embedder.js";
import { serverBot, type BrowserBundle, type ServerBundle } from "../src/lib/chatbot/bot.js";
import type { ChatContext, ChatEngine } from "../src/lib/chatbot/engine.js";

const MAX_QUESTION = 300;
const MAX_BODY = 2048;
const PER_MINUTE = 20;

let loading: Promise<ChatEngine> | null = null;

async function engineFor(origin: string): Promise<ChatEngine> {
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
    ]).then(([bot, server, model, vocab]) => serverBot(bot, server, parseModel(model, vocab)));
    // A failed load is tried again on the next request
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

// Best effort, per instance: enough to stop one visitor from hammering the function
const recent = new Map<string, { count: number; reset: number }>();
function limited(ip: string) {
  const now = Date.now();
  if (recent.size > 5000) for (const [key, v] of recent) if (v.reset < now) recent.delete(key);
  const entry = recent.get(ip);
  if (!entry || entry.reset < now) {
    recent.set(ip, { count: 1, reset: now + 60_000 });
    return false;
  }
  entry.count++;
  return entry.count > PER_MINUTE;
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
  if (limited(ip)) return json({ error: "Too many questions. Please wait a minute." }, 429, { "retry-after": "60" });

  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({ error: "Send JSON" }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "Too long" }, 413);
  let body: { question?: unknown; context?: { projectId?: unknown; tech?: unknown } };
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

  const started = Date.now();
  try {
    const engine = await engineFor(url.origin);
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
