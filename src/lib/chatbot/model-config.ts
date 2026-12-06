/**
 * Which Gemini models the chat uses, chosen in the admin (Chatbot page) so a retired model can be replaced
 * without touching the code or rebuilding the site.
 *
 * The choice is saved in Convex (`chatbot_settings`, see convex/chatbot.ts) and read here through Convex's HTTP
 * API, at most once a minute per server instance, so a change reaches the live chat within about a minute and
 * the free Convex plan barely notices. If Convex can't be reached (or nothing was saved yet) the chat uses
 * GEMINI_MODEL / GEMINI_FALLBACK_MODEL from the environment, then the built-in defaults below.
 *
 * The models are always tried as: main, backup, then the built-in default, so even a wrong or retired model
 * in the admin still gets an answer from Gemini (and api/chat.ts emails me to pick a new one).
 * Only relative imports here: the Vercel function in api/ imports this file.
 */

/** Flash-Lite answers in 1-2 s on the free tier; "-latest" names follow Google's newest version */
export const DEFAULT_MODEL = "gemini-flash-lite-latest";
/** The full Flash model took ~30 s on the free tier (Dec 2026), so it's only the backup */
export const DEFAULT_FALLBACK_MODEL = "gemini-flash-latest";

export interface ChatModels {
  model: string;
  fallbackModel: string;
  /** Where the choice came from, for the logs */
  source: "admin" | "env" | "default";
}

/** A Gemini model id as Google writes it ("gemini-2.5-flash-lite"), optionally with the "models/" prefix */
const MODEL_ID = /^[a-z0-9][a-z0-9.-]{1,79}$/;
export const cleanModelId = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const id = value.trim().replace(/^models\//, "");
  return MODEL_ID.test(id) ? id : null;
};

const FRESH_MS = 60_000;
/** After a failed read, wait a little before asking Convex again so a Convex outage doesn't slow every question */
const RETRY_MS = 30_000;
const TIMEOUT_MS = 1500;

let cached: { value: ChatModels; until: number } | null = null;
let reading: Promise<ChatModels> | null = null;

function fromEnv(env: Record<string, string | undefined>): ChatModels {
  const model = cleanModelId(env.GEMINI_MODEL);
  const fallbackModel = cleanModelId(env.GEMINI_FALLBACK_MODEL);
  return {
    model: model ?? DEFAULT_MODEL,
    fallbackModel: fallbackModel ?? DEFAULT_FALLBACK_MODEL,
    source: model || fallbackModel ? "env" : "default",
  };
}

async function fromConvex(convexUrl: string, fetchImpl: typeof fetch): Promise<{ model: string; fallbackModel: string } | null> {
  const res = await fetchImpl(new URL("/api/query", convexUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: "chatbot:modelChoice", args: {}, format: "json" }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`convex ${res.status}`);
  const data = (await res.json()) as { status?: string; value?: { model?: unknown; fallbackModel?: unknown } | null };
  if (data.status !== "success") throw new Error("convex query failed");
  const model = cleanModelId(data.value?.model);
  if (!model) return null;
  return { model, fallbackModel: cleanModelId(data.value?.fallbackModel) ?? DEFAULT_FALLBACK_MODEL };
}

/** The models to use now. Never throws and never waits more than about 1.5 s (only once a minute at most). */
export async function chatModels(env: Record<string, string | undefined>, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<ChatModels> {
  if (cached && now < cached.until) return cached.value;
  const convexUrl = env.VITE_CONVEX_URL || env.CONVEX_URL;
  if (!convexUrl) return fromEnv(env);
  reading ??= (async () => {
    try {
      const saved = await fromConvex(convexUrl, fetchImpl);
      const value: ChatModels = saved ? { ...saved, source: "admin" } : fromEnv(env);
      cached = { value, until: Date.now() + FRESH_MS };
      return value;
    } catch (error) {
      console.warn(JSON.stringify({ chat: "model_choice_unreadable", error: String(error) }));
      // Keep the last good choice if there is one: a short Convex hiccup shouldn't switch models
      const value = cached?.value ?? fromEnv(env);
      cached = { value, until: Date.now() + RETRY_MS };
      return value;
    } finally {
      reading = null;
    }
  })();
  return reading;
}

/** The order to try models in: main, backup, then the built-in default as the last resort */
export const modelOrder = (m: ChatModels) => [...new Set([m.model, m.fallbackModel, DEFAULT_MODEL])];

/** For tests */
export const resetModelCache = () => {
  cached = null;
  reading = null;
};
