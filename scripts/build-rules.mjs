// Builds the Rules quick reference (shared/rulesRef.ts) from the copy of the ruleset in
// rules/Rules.md, into src/rules/rules-index.json, which the app loads as a static file.
//
//   npm run rules:build    rebuild from the copy (also part of `npm run build`)
//   npm run rules:update   fetch the latest Rules.md from GitHub first, then rebuild
//
// The copy lives in this repo so a build never depends on the network; run rules:update when the
// ruleset changes and commit both files.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRulesIndex, RULES_SOURCE } from "../shared/rulesRef.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "rules", "Rules.md");
const target = join(root, "src", "rules", "rules-index.json");

if (process.argv.includes("--fetch")) {
  const url = `https://raw.githubusercontent.com/${RULES_SOURCE.repo}/main/${RULES_SOURCE.path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download ${url}: ${res.status}`);
  writeFileSync(source, await res.text());
  console.log(`Updated rules/Rules.md from ${url}`);
}

const index = buildRulesIndex(readFileSync(source, "utf8"));
writeFileSync(target, JSON.stringify(index) + "\n");
console.log(`Wrote ${index.sections.length} sections and ${Object.keys(index.keywords).length} keywords to src/rules/rules-index.json`);
