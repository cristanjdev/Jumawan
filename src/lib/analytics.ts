import { api } from "../../convex/_generated/api";
import { convexClient } from "@/lib/convexClient";

const SESSION_KEY = "cj-visit-tracked";
let trackedThisLoad = false;

/**
 * Records one anonymous visit per browser session: one small Convex write instead of one per section
 * on every page load. Reloads and moving around the page within the session don't count again.
 * Nothing identifying is stored (see convex/analytics.ts); the session flag is in sessionStorage, not a
 * cookie, and is gone when the tab closes.
 */
export function trackVisit() {
  if (trackedThisLoad) return;
  trackedThisLoad = true;
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return;
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // Storage blocked (private mode, strict settings): still count this page load once
  }
  convexClient
    .mutation(api.analytics.track, { event_type: "page_view", page_url: window.location.pathname || "/" })
    .catch((error: unknown) => console.warn("Analytics tracking error:", error));
}
