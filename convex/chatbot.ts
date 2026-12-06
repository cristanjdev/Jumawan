/**
 * The portfolio chat's AI model, chosen in the admin's Chatbot page instead of in the code.
 *
 * When Google retires a Gemini model, pick a current one here: the site's chat function (api/chat.ts in the
 * site repo, through src/lib/chatbot/model-config.ts) reads `modelChoice` at most once a minute, so the change
 * is live within about a minute, with no code change, rebuild or Publish.
 *
 * Listing Google's models and testing one need the Gemini API key in the Convex environment too (the site's
 * copy lives in Vercel):  npx convex env set GEMINI_API_KEY <key>
 * Without it, a model id can still be typed in and saved.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, query } from "./_generated/server";
import { adminMutation, adminQuery } from "./auth";

/** Same defaults as the site (src/lib/chatbot/model-config.ts): used until a choice is saved */
export const DEFAULT_MODEL = "gemini-flash-lite-latest";
export const DEFAULT_FALLBACK_MODEL = "gemini-flash-latest";

const MODEL_ID = /^[a-z0-9][a-z0-9.-]{1,79}$/;
function modelId(value: string, label: string) {
  const id = value.trim().replace(/^models\//, "");
  if (!MODEL_ID.test(id)) throw new ConvexError(`${label} isn't a valid model id (for example "gemini-2.5-flash-lite")`);
  return id;
}

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";
function geminiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ConvexError("Add the Gemini API key to Convex first: npx convex env set GEMINI_API_KEY <key>");
  return key;
}

/** What the site's chat reads. Only model names: nothing private. Null until a choice is saved. */
export const modelChoice = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("chatbot_settings").first();
    return row ? { model: row.model, fallbackModel: row.fallback_model } : null;
  },
});

/** For the admin page */
export const settings = adminQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("chatbot_settings").first();
    return {
      model: row?.model ?? DEFAULT_MODEL,
      fallbackModel: row?.fallback_model ?? DEFAULT_FALLBACK_MODEL,
      saved: !!row,
      updatedAt: row?.updated_at ?? null,
      defaults: { model: DEFAULT_MODEL, fallbackModel: DEFAULT_FALLBACK_MODEL },
      canTest: !!process.env.GEMINI_API_KEY,
    };
  },
});

export const saveModels = adminMutation({
  args: { model: v.string(), fallbackModel: v.string() },
  handler: async (ctx, args) => {
    const model = modelId(args.model, "The main model");
    const fallbackModel = modelId(args.fallbackModel, "The backup model");
    const row = await ctx.db.query("chatbot_settings").first();
    const value = { model, fallback_model: fallbackModel, updated_at: Date.now() };
    if (row) await ctx.db.patch(row._id, value);
    else await ctx.db.insert("chatbot_settings", value);
    return { model, fallbackModel };
  },
});

/** Back to the built-in defaults (the site then uses its environment settings, if any, or the defaults) */
export const resetModels = adminMutation({
  args: {},
  handler: async (ctx) => {
    for (const row of await ctx.db.query("chatbot_settings").collect()) await ctx.db.delete(row._id);
  },
});

/** Text-generating Gemini models Google offers right now, newest names first */
export const listModels = action({
  args: { adminToken: v.string() },
  handler: async (ctx, { adminToken }) => {
    await ctx.runQuery(internal.publish.checkAdmin, { adminToken });
    const key = geminiKey();
    const found: { id: string; name: string; description: string }[] = [];
    let pageToken = "";
    for (let page = 0; page < 5; page++) {
      const res = await fetch(`${GEMINI}/models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, {
        headers: { "x-goog-api-key": key },
      });
      if (!res.ok) throw new ConvexError(`Google didn't list the models (HTTP ${res.status})`);
      const data = (await res.json()) as {
        models?: { name: string; displayName?: string; description?: string; supportedGenerationMethods?: string[] }[];
        nextPageToken?: string;
      };
      for (const m of data.models ?? []) {
        const id = m.name.replace(/^models\//, "");
        // Chat needs text in, text out: skip embeddings, speech, image, video, live-audio and robotics models
        if (!id.startsWith("gemini") || !m.supportedGenerationMethods?.includes("generateContent")) continue;
        if (/embedding|tts|image|audio|live|robotics|computer-use|veo|imagen/.test(id)) continue;
        found.push({ id, name: m.displayName ?? id, description: (m.description ?? "").slice(0, 200) });
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return found.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  },
});

/**
 * Asks a model one short question the same way the chat does (system instruction + JSON answer), so a model
 * that's retired, slow, or can't do JSON answers shows up here before it's saved. Uses one request of quota.
 */
export const testModel = action({
  args: { adminToken: v.string(), model: v.string() },
  handler: async (ctx, { adminToken, model }) => {
    await ctx.runQuery(internal.publish.checkAdmin, { adminToken });
    const id = modelId(model, "The model");
    const key = geminiKey();
    const started = Date.now();
    try {
      const res = await fetch(`${GEMINI}/models/${encodeURIComponent(id)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: "You are a portfolio website's chat. Answer in one short, friendly sentence." }] },
          contents: [{ role: "user", parts: [{ text: "Hi! What can you help me with?" }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 1024,
            responseMimeType: "application/json",
            responseSchema: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] },
          },
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const ms = Date.now() - started;
      if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 400);
        const message = (() => {
          try {
            return (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? body;
          } catch {
            return body;
          }
        })();
        const why =
          res.status === 404 ? "Google doesn't have this model (retired or misspelled)."
          : res.status === 429 ? "The free quota for this model is used up right now. Try again later or pick another."
          : res.status === 400 ? "This model can't answer the way the chat asks (it needs system instructions and JSON answers)."
          : res.status === 403 ? "The API key isn't allowed to use this model."
          : "Google couldn't answer right now.";
        return { ok: false as const, status: res.status, ms, message: `${why} ${message}`.trim().slice(0, 400) };
      }
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const raw = (data.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
      let reply = "";
      try {
        reply = String((JSON.parse(raw) as { text?: unknown }).text ?? "");
      } catch {
        return { ok: false as const, status: 200, ms, message: "The model answered, but not in the JSON format the chat needs." };
      }
      return { ok: true as const, status: 200, ms, message: reply.slice(0, 300) };
    } catch (error) {
      return { ok: false as const, status: 0, ms: Date.now() - started, message: `No answer within 30 seconds (${String(error).slice(0, 120)})` };
    }
  },
});
