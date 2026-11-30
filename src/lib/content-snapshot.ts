import snapshot from "@/data/content-snapshot.json";

/**
 * The site's content, saved from Convex by scripts/snapshot-content.mjs when the site is built.
 * Visitors read only this, so they don't spend the Convex free plan; admin changes go live when the
 * site is rebuilt ("Publish to site" in the admin).
 */
type SnapshotTable = keyof typeof snapshot.data;

const assets: Record<string, string> = snapshot.assets;

/** Points every Convex file link in a value at the copy saved under /content, served by Vercel */
function withLocalAssets<T>(value: T): T {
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

const tables = new Map<SnapshotTable, unknown[]>();

/** A table from the snapshot, with its file links pointing at the local copies. The same array on every call. */
export function snapshotRows<T>(table: SnapshotTable): T[] {
  if (!tables.has(table)) tables.set(table, withLocalAssets(snapshot.data[table] as unknown[]));
  return tables.get(table) as T[];
}
