/**
 * Copies the site's content out of Convex so visitors don't spend the Convex free plan:
 *  - every image the public pages show is resized, saved as WebP under public/content/ and served by Vercel
 *  - the public tables are saved to src/data/content-snapshot.json, which the site shows straight away
 *    (and keeps showing if Convex can't be reached)
 *
 * Run it after changing content in the admin, then commit and push:
 *   npm run snapshot                      exports from Convex first (npx convex export --include-file-storage)
 *   npm run snapshot -- --zip <file.zip>  uses an export you already downloaded
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "content");
const snapshotFile = join(root, "src", "data", "content-snapshot.json");

// ---- 1. Get the export ----------------------------------------------------------------------------
const zipArg = process.argv.indexOf("--zip");
let zipPath = zipArg > -1 ? resolve(process.argv[zipArg + 1] ?? "") : "";
if (!zipPath) {
  zipPath = join(tmpdir(), `convex-export-${Date.now()}.zip`);
  console.log("Exporting from Convex…");
  execFileSync("npx", ["convex", "export", "--include-file-storage", "--path", zipPath], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}
if (!existsSync(zipPath)) throw new Error(`No export at ${zipPath}`);

const zip = unzipSync(readFileSync(zipPath));
const readTable = (name) => {
  const file = zip[`${name}/documents.jsonl`];
  if (!file) return [];
  return strFromU8(file).split("\n").filter(Boolean).map((line) => JSON.parse(line));
};

// ---- 2. The public tables, filtered and sorted the way the public queries return them -------------------
const byOrder = (a, b) => a.order_index - b.order_index || a._creationTime - b._creationTime;
const byCreation = (a, b) => a._creationTime - b._creationTime;
const active = (row) => row.is_active;

const data = {
  projects: readTable("projects").sort(byOrder),
  certificates: readTable("certificates").sort(byOrder),
  workExperience: readTable("work_experience").sort(byOrder),
  education: readTable("education").sort(byOrder),
  aboutSectionImages: readTable("about_section_images").sort(byOrder).filter(active),
  heroSettings: readTable("hero_settings").filter(active).sort(byOrder),
  skillCategories: readTable("skill_categories").sort(byOrder).filter(active),
  tools: readTable("tools").sort(byCreation).filter(active),
};

// ---- 3. The files they point at, and how large each needs to be (longest side, in pixels) --------------
const HERO_SIZES = { profile_image: 1000, depth_map: 1000, hover_logo: 800 };
const FIELD_SIZES = {
  "certificates.image_url": 1600, // the zoomed view
  "certificates.verification_image_url": 1600,
  "certificates.thumbnail_url": 640,
  "tools.icon_url": 256,
  "projects.image_url": 1400,
};
const DEFAULT_SIZE = 1200;

const wanted = new Map(); // storage id -> largest size it's shown at
const collect = (table, row, value, field) => {
  if (typeof value === "string") {
    const id = /[?&]storageId=([a-z0-9]+)/i.exec(value)?.[1];
    if (!id) return;
    const size = table === "heroSettings" ? HERO_SIZES[row.type] ?? DEFAULT_SIZE : FIELD_SIZES[`${table}.${field}`] ?? DEFAULT_SIZE;
    wanted.set(id, Math.max(wanted.get(id) ?? 0, size));
  } else if (Array.isArray(value)) {
    value.forEach((v) => collect(table, row, v, field));
  } else if (value && typeof value === "object") {
    Object.entries(value).forEach(([k, v]) => collect(table, row, v, k));
  }
};
for (const [table, rows] of Object.entries(data)) {
  for (const row of rows) Object.entries(row).forEach(([field, value]) => collect(table, row, value, field));
}

// ---- 4. Write the files ------------------------------------------------------------------------------
mkdirSync(outDir, { recursive: true });
const storageFiles = new Map(
  Object.keys(zip)
    .filter((name) => name.startsWith("_storage/") && !name.endsWith(".jsonl"))
    .map((name) => [name.slice("_storage/".length).split(".")[0], name]),
);

const assets = {};
let before = 0;
let after = 0;
for (const [id, size] of wanted) {
  const name = storageFiles.get(id);
  if (!name) {
    console.warn(`  missing from the export: ${id} (it will keep loading from Convex)`);
    continue;
  }
  const input = Buffer.from(zip[name]);
  const ext = name.split(".").pop().toLowerCase();
  before += input.length;

  let output = input;
  let outExt = ext;
  if (["png", "jpg", "jpeg", "webp", "gif", "avif"].includes(ext)) {
    const encoded = await sharp(input, { animated: ext === "gif" })
      .rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80, alphaQuality: 90, effort: 5 })
      .toBuffer();
    // A WebP that was already small enough stays as it was
    output = ext === "webp" && input.length <= encoded.length ? input : encoded;
    outExt = "webp";
  }
  after += output.length;
  const file = `${id}.${outExt}`;
  writeFileSync(join(outDir, file), output);
  assets[id] = `/content/${file}`;
}

// Files from an older snapshot that nothing points at any more
const keep = new Set(Object.values(assets).map((p) => p.slice("/content/".length)));
for (const file of readdirSync(outDir)) if (!keep.has(file)) rmSync(join(outDir, file));

mkdirSync(dirname(snapshotFile), { recursive: true });
writeFileSync(snapshotFile, `${JSON.stringify({ generatedAt: new Date().toISOString(), assets, data }, null, 1)}\n`);

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log(`Saved ${Object.keys(assets).length} files to public/content (${mb(before)} -> ${mb(after)})`);
console.log(`Saved ${Object.values(data).reduce((n, rows) => n + rows.length, 0)} rows to src/data/content-snapshot.json`);
