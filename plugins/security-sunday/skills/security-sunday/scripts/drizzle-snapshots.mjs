#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const repos = process.argv.slice(2);
if (repos.length === 0) {
  console.error("usage: drizzle-snapshots.mjs REPO...   (read-only)");
  process.exit(2);
}

function tracked(repo) {
  const out = execFileSync("git", ["-C", repo, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return out.split("\0").filter((file) => file && existsSync(join(repo, file)));
}

function folders(files) {
  const known = new Set(files);
  const found = new Map();
  const add = (folder, layout, file) => {
    const key = `${layout} ${folder}`;
    if (!found.has(key)) found.set(key, { folder, layout, files: [] });
    found.get(key).files.push(file);
  };
  for (const file of files) {
    const dir = dirname(file);
    if (/^\d+_snapshot\.json$/.test(basename(file))) add(dir, known.has(join(dir, "_journal.json")) ? "journal" : "other", file);
    else if (basename(file) === "snapshot.json" && known.has(join(dir, "migration.sql"))) add(dirname(dir), "other", file);
  }
  return [...found.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

function newest(repo, folder) {
  const { entries } = JSON.parse(readFileSync(join(repo, folder, "_journal.json"), "utf8"));
  return entries?.length ? `${entries.at(-1).tag.split("_")[0]}_snapshot.json` : null;
}

function verdict(repo, { folder, layout, files }) {
  if (layout === "other") return "OTHER LAYOUT: report, do not change";
  const keep = newest(repo, folder);
  if (!files.some((file) => basename(file) === keep)) return `NEWEST MISSING (${keep}): report, do not change`;
  return files.length > 1 ? `PILED UP: keep ${keep}` : "clean";
}

let failed = false;
for (const arg of repos) {
  const repo = resolve(arg);
  try {
    const list = folders(tracked(repo));
    if (list.length === 0) console.log(`${basename(repo)}\tno snapshots`);
    for (const item of list) {
      const mb = item.files.reduce((sum, file) => sum + statSync(join(repo, file)).size, 0) / 1e6;
      console.log(`${basename(repo)}\t${item.folder}\t${item.files.length}\t${mb.toFixed(1)} MB\t${verdict(repo, item)}`);
    }
  } catch (error) {
    failed = true;
    console.error(`${basename(repo)}\tcould not be read: ${error.message.split("\n")[0]}`);
  }
}
process.exit(failed ? 1 : 0);
