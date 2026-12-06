/**
 * Emails me when the chat catches spam: a visitor sending questions too fast, hitting a daily Gemini cap, or a
 * script calling the API directly (blocked by BotID).
 *
 * At most one email an hour: the first spam event in an hour sends it, with what happened that hour so far and
 * in the hour before (events after the email are counted and show up in the next one). The counts live in the
 * same Redis as the rate limits (src/lib/chatbot/limits.ts), so the hourly limit holds across server instances.
 *
 * Sent through Resend (RESEND_API_KEY, added by the Vercel Marketplace integration) to ALERT_EMAIL_TO.
 * ALERT_EMAIL_FROM sets the sender (Resend's test sender until a domain is verified).
 * The email never contains the question or the visitor's IP, only a short hash of it.
 * Only relative imports here: the Vercel function in api/ imports this file.
 */
import type { Counter } from "./limits.js";

export const SPAM_KINDS = {
  rate_limited: "Asked more than the per-minute limit (got \"please wait a minute\")",
  ip_daily_cap: "Used up one visitor's daily Gemini answers (got my trained model instead)",
  site_daily_cap: "The whole site reached its daily Gemini cap (everyone gets my trained model until midnight Pacific)",
  bot_blocked: "A script or bot called the chat API directly (blocked by BotID, 403)",
} as const;
export type SpamKind = keyof typeof SPAM_KINDS;
const KINDS = Object.keys(SPAM_KINDS) as SpamKind[];

export interface AlertSettings {
  apiKey: string;
  to: string;
  from: string;
  /** Link to the Vercel project, for the "see more" line */
  dashboard?: string;
  /** The admin's Chatbot page, where the model is chosen */
  adminUrl?: string;
}

const hourOf = (now: number) => Math.floor(now / 3_600_000);
const TTL = 3 * 3600;

/** Formats a time in Pacific (the quota's clock) and Manila (mine) */
const when = (now: number) => {
  const fmt = (timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(now);
  return `${fmt("Asia/Manila")} Philippine time (${fmt("America/Los_Angeles")} Pacific)`;
};

async function counts(counter: Counter, hour: number) {
  const out = {} as Record<SpamKind, number>;
  for (const kind of KINDS) out[kind] = await counter.get(`alert:ev:${hour}:${kind}`);
  return out;
}

const summary = (c: Record<SpamKind, number>) =>
  KINDS.filter((k) => c[k] > 0)
    .map((k) => `  • ${c[k]} × ${SPAM_KINDS[k]}`)
    .join("\n") || "  • nothing";

export function alertEmail(kind: SpamKind, ipHash: string, now: number, thisHour: Record<SpamKind, number>, lastHour: Record<SpamKind, number>, dashboard?: string) {
  const subject = `Portfolio chat: spam caught (${kind.replace(/_/g, " ")})`;
  const text = [
    `Your portfolio chat caught spam at ${when(now)}.`,
    "",
    `What happened: ${SPAM_KINDS[kind]}.`,
    `Visitor: ${ipHash.slice(0, 10)} (a hash of their IP address, not the IP itself)`,
    "",
    "This hour so far:",
    summary(thisHour),
    "",
    "The hour before:",
    summary(lastHour),
    "",
    "Nothing is broken: the chat keeps answering real visitors, and spam never uses more than its limits.",
    "You'll get at most one of these emails an hour. Later events this hour are counted in the next email.",
    dashboard ? `\nMore detail (Firewall > Traffic, and Logs): ${dashboard}` : "",
  ].join("\n");
  return { subject, text };
}

/**
 * Records a spam event and sends the hourly email if this is the first one this hour.
 * Never throws: a failed alert must not break the chat.
 */
export async function reportSpam(counter: Counter, kind: SpamKind, ipHash: string, settings: AlertSettings | null, now = Date.now()): Promise<"sent" | "counted" | "failed"> {
  try {
    const hour = hourOf(now);
    await counter.hit(`alert:ev:${hour}:${kind}`, TTL);
    if (!settings) return "counted";
    // Only the first event this hour sends an email
    if ((await counter.hit(`alert:sent:${hour}`, TTL)) !== 1) return "counted";
    const { subject, text } = alertEmail(kind, ipHash, now, await counts(counter, hour), await counts(counter, hour - 1), settings.dashboard);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: settings.from, to: [settings.to], subject, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.warn(JSON.stringify({ chat: "alert_failed", status: res.status, body: (await res.text().catch(() => "")).slice(0, 300) }));
      return "failed";
    }
    console.log(JSON.stringify({ chat: "alert_sent", kind }));
    return "sent";
  } catch (error) {
    console.warn(JSON.stringify({ chat: "alert_failed", error: String(error) }));
    return "failed";
  }
}

export function modelEmail(model: string, status: number, now: number, adminUrl: string) {
  const subject = `Portfolio chat: the AI model "${model}" stopped working`;
  const text = [
    `At ${when(now)}, Google answered that the chat's AI model "${model}" ${status === 404 ? "no longer exists (it was probably retired)" : "can't answer the chat's requests"} (HTTP ${status}).`,
    "",
    "Nothing is down: the chat moved on to the backup model, then the built-in default, and visitors still get answers.",
    "",
    `To fix it, open the admin's Chatbot page (${adminUrl}), pick a current model, press Test, then Save.`,
    "The live chat picks up the change within about a minute. No code change or Publish is needed.",
    "",
    "You'll get at most one of these emails a day for each model.",
  ].join("\n");
  return { subject, text };
}

/**
 * Emails me (at most once a day per model) that a model Google says is gone or unusable is still selected.
 * Never throws: a failed alert must not break the chat.
 */
export async function reportUnusableModel(counter: Counter, model: string, status: number, settings: AlertSettings | null, now = Date.now()): Promise<"sent" | "counted" | "failed"> {
  try {
    const day = Math.floor(now / 86_400_000);
    if ((await counter.hit(`alert:model:${day}:${model}`, 2 * 86_400)) !== 1 || !settings) return "counted";
    const { subject, text } = modelEmail(model, status, now, settings.adminUrl ?? "the admin site, Chatbot page");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: settings.from, to: [settings.to], subject, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.warn(JSON.stringify({ chat: "alert_failed", status: res.status, body: (await res.text().catch(() => "")).slice(0, 300) }));
      return "failed";
    }
    console.log(JSON.stringify({ chat: "alert_sent", kind: "unusable_model", model }));
    return "sent";
  } catch (error) {
    console.warn(JSON.stringify({ chat: "alert_failed", error: String(error) }));
    return "failed";
  }
}

/** The email settings from the environment; null (count only, no email) without a Resend key or an address */
export function alertSettingsFromEnv(env: Record<string, string | undefined>): AlertSettings | null {
  const apiKey = env.RESEND_API_KEY;
  const to = env.ALERT_EMAIL_TO;
  if (!apiKey || !to) return null;
  return {
    apiKey,
    to,
    from: env.ALERT_EMAIL_FROM || "Portfolio chat <onboarding@resend.dev>",
    dashboard: env.ALERT_DASHBOARD_URL || "https://vercel.com/blutechs-projects-11ef21f1/cjjumawan14/firewall",
    adminUrl: env.ADMIN_CHATBOT_URL || "the admin site, Chatbot page",
  };
}
