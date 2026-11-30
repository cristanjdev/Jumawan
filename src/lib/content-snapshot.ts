import { useEffect, useMemo, useState } from "react";
import { useConvex } from "convex/react";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import snapshot from "@/data/content-snapshot.json";

/**
 * The site's content as it was when `npm run snapshot` last ran (scripts/snapshot-content.mjs).
 * Pages show it straight away and keep showing it when Convex can't be reached; the live data
 * replaces it once it arrives.
 */
type SnapshotTable = keyof typeof snapshot.data;

const assets: Record<string, string> = snapshot.assets;

/**
 * Points every Convex file link in a value at the copy saved under /content, served by Vercel,
 * so visitors don't use the Convex bandwidth allowance. Files added since the snapshot still load from Convex.
 */
export function withLocalAssets<T>(value: T): T {
  if (typeof value === "string") {
    const id = /[?&]storageId=([a-z0-9]+)/i.exec(value)?.[1];
    return (id && assets[id] ? assets[id] : value) as T;
  }
  if (Array.isArray(value)) return value.map(withLocalAssets) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withLocalAssets(v)])) as T;
  }
  return value;
}

/** A table from the snapshot, with its file links already local */
export function snapshotRows<T>(table: SnapshotTable): T[] {
  return withLocalAssets(snapshot.data[table]) as unknown as T[];
}

/**
 * A live Convex query that never throws: until it answers, or if it fails (for example when the
 * deployment is down), it returns the snapshot. Either way file links point at the local copies.
 */
export function useLiveQuery<Q extends FunctionReference<"query", "public", Record<string, never>>>(
  query: Q,
  table: SnapshotTable,
): FunctionReturnType<Q> {
  const convex = useConvex();
  const [live, setLive] = useState<FunctionReturnType<Q> | undefined>(undefined);

  useEffect(() => {
    const watch = convex.watchQuery(query, {});
    const read = () => {
      try {
        const value = watch.localQueryResult();
        if (value !== undefined) setLive(value);
      } catch {
        // The query failed: keep what's shown (convex/react's useQuery would throw here and take the page down)
      }
    };
    read();
    return watch.onUpdate(read);
  }, [convex, query]);

  return useMemo(
    () => (live === undefined ? snapshotRows(table) : withLocalAssets(live)) as FunctionReturnType<Q>,
    [live, table],
  );
}
