/**
 * Spam limits for /api/chat, keyed by the visitor's IP (Vercel sets x-forwarded-for itself, so it can't be faked).
 *
 *  - every question:   PER_MINUTE per IP per minute, then 429
 *  - Gemini answers:   a daily cap per IP and a daily cap for the whole site; past either, the trained bot answers
 *                      instead, so one spammer can't use up the free Gemini quota for everyone
 *
 * Counts live in Upstash Redis when it's connected (KV_REST_API_URL + KV_REST_API_TOKEN from the Vercel
 * Marketplace, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN), so they hold across every server
 * instance. Without it, or if Redis doesn't answer in time, each instance counts in memory (best effort).
 * Only a hash of the IP is stored, never the IP itself or the question, and every count expires on its own.
 * Days follow Pacific time, when Google resets the free Gemini quota.
 * Only relative imports here: the Vercel function in api/ imports this file.
 */

export interface LimitSettings {
  perMinute: number;
  geminiPerIpPerDay: number;
  geminiPerDay: number;
}

export const DEFAULT_LIMITS: LimitSettings = { perMinute: 20, geminiPerIpPerDay: 30, geminiPerDay: 200 };

/** Adds one to a counter and returns the new count; the counter disappears after ttlSeconds */
export interface Counter {
  hit(key: string, ttlSeconds: number): Promise<number>;
  /** The current count (0 if none) */
  get(key: string): Promise<number>;
}

export function memoryCounter(): Counter {
  const counts = new Map<string, { n: number; expires: number }>();
  return {
    async hit(key, ttlSeconds) {
      const now = Date.now();
      if (counts.size > 10_000) for (const [k, v] of counts) if (v.expires < now) counts.delete(k);
      const entry = counts.get(key);
      if (!entry || entry.expires < now) {
        counts.set(key, { n: 1, expires: now + ttlSeconds * 1000 });
        return 1;
      }
      return ++entry.n;
    },
    async get(key) {
      const entry = counts.get(key);
      return entry && entry.expires >= Date.now() ? entry.n : 0;
    },
  };
}

/** Upstash's REST API: INCR, then set the expiry only when the key is new. Throws on any failure. */
export function redisCounter(url: string, token: string, timeoutMs = 1500): Counter {
  const run = async (commands: string[][]) => {
    const res = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    if (out?.[0]?.error) throw new Error(`redis: ${out[0].error}`);
    return out?.[0]?.result;
  };
  return {
    async hit(key, ttlSeconds) {
      const n = Number(await run([["INCR", key], ["EXPIRE", key, String(ttlSeconds), "NX"]]));
      if (!Number.isFinite(n)) throw new Error("redis: bad reply");
      return n;
    },
    async get(key) {
      const value = await run([["GET", key]]);
      return value == null ? 0 : Number(value) || 0;
    },
  };
}

/** Redis first; if it fails, the in-memory counter (and a warning in the logs) */
export function counterWithFallback(primary: Counter | null, fallback: Counter): Counter {
  if (!primary) return fallback;
  return {
    async hit(key, ttlSeconds) {
      try {
        return await primary.hit(key, ttlSeconds);
      } catch (error) {
        console.warn(JSON.stringify({ chat: "limits_redis_failed", error: String(error) }));
        return fallback.hit(key, ttlSeconds);
      }
    },
    async get(key) {
      try {
        return await primary.get(key);
      } catch {
        return fallback.get(key);
      }
    },
  };
}

export async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`cjjumawan-chat:${ip}`));
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The current date in Pacific time, e.g. "2026-12-06" */
export const pacificDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);

export class ChatLimits {
  constructor(
    readonly counter: Counter,
    private readonly settings: LimitSettings = DEFAULT_LIMITS,
  ) {}

  /** True when this visitor has asked too many questions this minute */
  async tooFast(ipHash: string, now = Date.now()): Promise<boolean> {
    const minute = Math.floor(now / 60_000);
    return (await this.counter.hit(`chat:m:${ipHash}:${minute}`, 90)) > this.settings.perMinute;
  }

  /**
   * Takes one Gemini answer from this visitor's and the site's daily allowance: "ok", or which cap is used up
   * (the trained bot answers then). The site count only moves when the visitor still has allowance left.
   */
  async allowGemini(ipHash: string, now = new Date()): Promise<"ok" | "ip_daily_cap" | "site_daily_cap"> {
    const day = pacificDay(now);
    const TWO_DAYS = 2 * 24 * 3600;
    if ((await this.counter.hit(`chat:gi:${ipHash}:${day}`, TWO_DAYS)) > this.settings.geminiPerIpPerDay) return "ip_daily_cap";
    return (await this.counter.hit(`chat:g:${day}`, TWO_DAYS)) <= this.settings.geminiPerDay ? "ok" : "site_daily_cap";
  }
}

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** The limits from the environment: Redis if connected, otherwise memory. Settings can be tuned with CHAT_* variables. */
export function limitsFromEnv(env: Record<string, string | undefined>, memory: Counter): ChatLimits {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return new ChatLimits(counterWithFallback(url && token ? redisCounter(url, token) : null, memory), {
    perMinute: num(env.CHAT_PER_MINUTE, DEFAULT_LIMITS.perMinute),
    geminiPerIpPerDay: num(env.CHAT_GEMINI_PER_IP_DAY, DEFAULT_LIMITS.geminiPerIpPerDay),
    geminiPerDay: num(env.CHAT_GEMINI_PER_DAY, DEFAULT_LIMITS.geminiPerDay),
  });
}
