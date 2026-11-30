/**
 * Saves the site's content from Convex into the site, so visitors never query Convex for it (the free
 * plan can't carry that traffic):
 *  - every image the public pages show is resized, saved as WebP under public/content/ and served by Vercel
 *  - the public tables are saved to src/data/content-snapshot.json, which the site reads
 *
 * It runs before every Vercel build, so "Publish to site" in the admin (which starts a build) brings the
 * site up to date. Images already in public/content are reused; only new ones are downloaded. If Convex
 * can't be reached, the snapshot already in the repo is kept and the build carries on.
 *
 *   npm run snapshot                      reads the live data through the public queries
 *   npm run snapshot -- --zip <file.zip>  uses an export (npx convex export --include-file-storage),
 *                                         which works even while the deployment is disabled
 *
 * Commit what it writes now and then, so builds have fewer images to download.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import { strFromU8, unzipSync } from "fflate";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "content");
const snapshotFile = join(root, "src", "data", "content-snapshot.json");

const localFile = join(root, "src", "data", "local-content.json");

/**
 * Adds the projects in src/data/local-content.json (added outside the admin; images in public/content-local),
 * unless Convex already has a project with the same title. Returns how many were added.
 */
function mergeLocalContent(data) {
  if (!existsSync(localFile)) return 0;
  const local = JSON.parse(readFileSync(localFile, "utf8"));
  let added = 0;
  for (const table of ["projects"]) {
    const rows = (data[table] ??= []);
    for (const row of local[table] ?? []) {
      const same = (r) => r._id === row._id || r.title?.trim().toLowerCase() === row.title?.trim().toLowerCase();
      if (rows.some(same)) continue;
      rows.push(row);
      added++;
    }
    rows.sort(byOrder);
  }
  return added;
}

const byOrder = (a, b) => a.order_index - b.order_index || a._creationTime - b._creationTime;
const byCreation = (a, b) => a._creationTime - b._creationTime;
const active = (row) => row.is_active;

/** The public tables from an export, filtered and sorted the way the public queries return them */
function loadFromZip(zipPath) {
  const zip = unzipSync(readFileSync(zipPath));
  const table = (name) =>
    strFromU8(zip[`${name}/documents.jsonl`] ?? new Uint8Array())
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const files = new Map(
    Object.keys(zip)
      .filter((name) => name.startsWith("_storage/") && !name.endsWith(".jsonl"))
      .map((name) => [name.slice("_storage/".length).split(".")[0], name]),
  );
  return {
    data: {
      projects: table("projects").sort(byOrder),
      certificates: table("certificates").sort(byOrder),
      workExperience: table("work_experience").sort(byOrder),
      education: table("education").sort(byOrder),
      aboutSectionImages: table("about_section_images").sort(byOrder).filter(active),
      heroSettings: table("hero_settings").filter(active).sort(byOrder),
      skillCategories: table("skill_categories").sort(byOrder).filter(active),
      tools: table("tools").sort(byCreation).filter(active),
    },
    async file(id) {
      const name = files.get(id);
      return name ? { bytes: Buffer.from(zip[name]), ext: name.split(".").pop().toLowerCase() } : null;
    },
  };
}

function convexUrl() {
  if (process.env.VITE_CONVEX_URL) return process.env.VITE_CONVEX_URL;
  const envFile = join(root, ".env.local");
  if (existsSync(envFile)) {
    const line = readFileSync(envFile, "utf8").split(/\r?\n/).find((l) => l.startsWith("VITE_CONVEX_URL="));
    if (line) return line.slice("VITE_CONVEX_URL=".length).trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("VITE_CONVEX_URL is not set");
}

const EXT = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "application/pdf": "pdf" };

/** The live public tables, through the same queries the site used to call */
async function loadLive() {
  const client = new ConvexHttpClient(convexUrl());
  const q = (fn) => client.query(fn, {});
  const [projects, certificates, workExperience, education, aboutSectionImages, heroSettings, skillCategories, tools] =
    await Promise.all([
      q(anyApi.projects.list),
      q(anyApi.certificates.list),
      q(anyApi.workExperience.list),
      q(anyApi.education.list),
      q(anyApi.aboutSectionImages.listActive),
      q(anyApi.heroSettings.listActive),
      q(anyApi.skillCategories.listActive),
      q(anyApi.tools.listActive),
    ]);
  return {
    data: { projects, certificates, workExperience, education, aboutSectionImages, heroSettings, skillCategories, tools },
    async file(id, url) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
      return { bytes: Buffer.from(await res.arrayBuffer()), ext: EXT[type] ?? "bin" };
    },
  };
}

// ---- 1. Read the content ----------------------------------------------------------------------------
const zipArg = process.argv.indexOf("--zip");
let source;
try {
  source = zipArg > -1 ? loadFromZip(resolve(process.argv[zipArg + 1] ?? "")) : await loadLive();
} catch (error) {
  if (zipArg > -1) throw error;
  console.warn(`Couldn't read the content from Convex, keeping the saved snapshot: ${error.message ?? error}`);
  // Still bring in anything new from local-content.json
  const saved = JSON.parse(readFileSync(snapshotFile, "utf8"));
  const added = mergeLocalContent(saved.data);
  if (added) {
    writeFileSync(snapshotFile, `${JSON.stringify(saved, null, 1)}
`);
    console.log(`Added ${added} local item(s) to the saved snapshot`);
  }
  process.exit(0);
}
const { data } = source;
const localAdded = mergeLocalContent(data);

// ---- 2. The files it points at, and how large each needs to be (longest side, in pixels) --------------
const HERO_SIZES = { profile_image: 1000, depth_map: 1000, hover_logo: 800 };
const FIELD_SIZES = {
  "certificates.image_url": 1600, // the zoomed view
  "certificates.verification_image_url": 1600,
  "certificates.thumbnail_url": 640,
  "tools.icon_url": 256,
  "projects.image_url": 1400,
};
const DEFAULT_SIZE = 1200;

const wanted = new Map(); // storage id -> { size: largest size it's shown at, url }
const collect = (table, row, value, field) => {
  if (typeof value === "string") {
    const id = /[?&]storageId=([a-z0-9]+)/i.exec(value)?.[1];
    if (!id) return;
    const size = table === "heroSettings" ? HERO_SIZES[row.type] ?? DEFAULT_SIZE : FIELD_SIZES[`${table}.${field}`] ?? DEFAULT_SIZE;
    wanted.set(id, { size: Math.max(wanted.get(id)?.size ?? 0, size), url: value });
  } else if (Array.isArray(value)) {
    value.forEach((v) => collect(table, row, v, field));
  } else if (value && typeof value === "object") {
    Object.entries(value).forEach(([k, v]) => collect(table, row, v, k));
  }
};
for (const [table, rows] of Object.entries(data)) {
  for (const row of rows) Object.entries(row).forEach(([field, value]) => collect(table, row, value, field));
}

// ---- 3. Write the files (a storage id's file never changes, so one already saved is reused) ------------
mkdirSync(outDir, { recursive: true });
const saved = new Map(readdirSync(outDir).map((file) => [file.split(".")[0], file]));

const assets = {};
let added = 0;
for (const [id, { size, url }] of wanted) {
  if (saved.has(id)) {
    assets[id] = `/content/${saved.get(id)}`;
    continue;
  }
  const file = await source.file(id, url);
  if (!file) {
    console.warn(`  couldn't get ${id} (it will load from Convex)`);
    continue;
  }
  let { bytes, ext } = file;
  if (["png", "jpg", "jpeg", "webp", "gif", "avif"].includes(ext)) {
    const encoded = await sharp(bytes, { animated: ext === "gif" })
      .rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80, alphaQuality: 90, effort: 5 })
      .toBuffer();
    // A WebP that was already small enough stays as it was
    if (!(ext === "webp" && bytes.length <= encoded.length)) bytes = encoded;
    ext = "webp";
  }
  const name = `${id}.${ext}`;
  writeFileSync(join(outDir, name), bytes);
  assets[id] = `/content/${name}`;
  added++;
}

// Files nothing points at any more
const keep = new Set(Object.values(assets).map((p) => p.slice("/content/".length)));
for (const file of readdirSync(outDir)) if (!keep.has(file)) rmSync(join(outDir, file));

mkdirSync(dirname(snapshotFile), { recursive: true });
writeFileSync(snapshotFile, `${JSON.stringify({ generatedAt: new Date().toISOString(), assets, data }, null, 1)}\n`);

const rows = Object.values(data).reduce((n, list) => n + list.length, 0);
console.log(`Content snapshot: ${rows} rows (${localAdded} from local-content.json), ${Object.keys(assets).length} files (${added} new)`);
