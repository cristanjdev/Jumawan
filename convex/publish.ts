/**
 * "Publish to site" in the admin. The public site doesn't read Convex: it shows a snapshot saved when it
 * is built (scripts/snapshot-content.mjs in the site repo), which keeps visitors off the Convex free plan.
 * Publishing starts a new Vercel build through a deploy hook, which saves a fresh snapshot.
 *
 * Setup: in Vercel, Project → Settings → Git → Deploy Hooks, create a hook for the main branch, then
 *   npx convex env set VERCEL_DEPLOY_HOOK_URL <the hook URL>
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery } from "./_generated/server";
import { requireAdmin } from "./auth";

export const checkAdmin = internalQuery({
  args: { adminToken: v.string() },
  handler: async (ctx, { adminToken }) => {
    await requireAdmin(ctx, adminToken);
  },
});

export const publishSite = action({
  args: { adminToken: v.string() },
  handler: async (ctx, { adminToken }) => {
    await ctx.runQuery(internal.publish.checkAdmin, { adminToken });

    const hook = process.env.VERCEL_DEPLOY_HOOK_URL;
    if (!hook) {
      throw new ConvexError("Publishing isn't set up yet: VERCEL_DEPLOY_HOOK_URL is missing in the Convex environment");
    }
    const response = await fetch(hook, { method: "POST" });
    if (!response.ok) {
      throw new ConvexError(`Vercel didn't start the build (HTTP ${response.status})`);
    }
    return { startedAt: Date.now() };
  },
});
