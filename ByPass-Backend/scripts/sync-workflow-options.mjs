#!/usr/bin/env node
// Keeps the GitHub Actions dropdowns in step with the repo.
//
// GitHub `workflow_dispatch` choice inputs are static YAML, so the lists of Edge Functions
// and migrations are generated into the workflow files between marker comments:
//
//   # BEGIN GENERATED: functions   …   # END GENERATED: functions
//   # BEGIN GENERATED: migrations  …   # END GENERATED: migrations
//
//   node scripts/sync-workflow-options.mjs          rewrite the lists
//   node scripts/sync-workflow-options.mjs --check  exit 1 if a list is stale (CI uses this)
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const functionsDir = join(root, "supabase/functions");
const functions = readdirSync(functionsDir)
  .filter((name) => !name.startsWith("_") && !name.startsWith("."))
  // This local compatibility alias is not deployed; production uses super-responder.
  .filter((name) => name !== "get_location_from_address")
  .filter((name) => statSync(join(functionsDir, name)).isDirectory())
  .filter((name) => existsSync(join(functionsDir, name, "index.ts")))
  .sort();

const migrations = readdirSync(join(root, "supabase/migrations"))
  .filter((name) => /^\d+_.+\.sql$/.test(name))
  .sort()
  .map((name) => name.replace(/\.sql$/, ""));

const targets = [
  { file: ".github/workflows/deploy-edge-function.yml", key: "functions", options: functions },
  // "latest" first: the default target applies everything pending.
  { file: ".github/workflows/deploy-database.yml", key: "migrations", options: ["latest", ...migrations.slice().reverse()] },
];

let stale = false;
for (const { file, key, options } of targets) {
  const path = join(root, file);
  const text = readFileSync(path, "utf8");
  const pattern = new RegExp(`([ \\t]*)# BEGIN GENERATED: ${key}\\n[\\s\\S]*?\\1# END GENERATED: ${key}`);
  const match = text.match(pattern);
  if (!match) throw new Error(`${file}: markers for "${key}" not found`);
  const indent = match[1];
  const body = options.map((o) => `${indent}- ${o}`).join("\n");
  const next = text.replace(pattern, `${indent}# BEGIN GENERATED: ${key}\n${body}\n${indent}# END GENERATED: ${key}`);
  if (next !== text) {
    stale = true;
    if (check) console.error(`${file}: "${key}" dropdown is out of date. Run: node scripts/sync-workflow-options.mjs`);
    else { writeFileSync(path, next); console.log(`updated ${file} (${options.length} ${key})`); }
  }
}
if (check && stale) process.exit(1);
if (!stale) console.log("workflow dropdowns are up to date");
