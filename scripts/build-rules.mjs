// Builds the Rules quick reference (shared/rulesRef.ts) from the copy of the ruleset in
// rules/Rules.md, into src/rules/rules-index.json, which the app loads as a static file.
//
//   npm run rules:build    rebuild from the copy
//   npm run rules:update   fetch the latest Rules.md from GitHub first, then rebuild
//
// The index is committed, so `npm run build` and deploys don't run this (or need the network).
// Run rules:update when the ruleset changes and commit both files; `npm run test:engine` fails
// if the committed index doesn't match the copy. The scripts pass --experimental-strip-types so
// Node versions before 22.18 can load shared/rulesRef.ts.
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
