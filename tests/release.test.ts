import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const version: string = JSON.parse(read("package.json")).version;

test("release: the changelog and README lead with this version", () => {
  assert.match(version, /^\d+\.\d+\.\d+(-[\w.]+)?$/);
  const first = read("CHANGELOG.md").match(/^## (\S+)/m)?.[1];
  assert.equal(first, version, "CHANGELOG.md's newest entry is package.json's version");
  assert.ok(read("README.md").includes(`(${version})`), "README's beta line names the version");
});

test("release: the web app manifest is linked, valid, and its icons exist", () => {
  assert.match(read("index.html"), /<link rel="manifest" href="\/manifest.webmanifest" \/>/);
  const m = JSON.parse(read("public/manifest.webmanifest"));
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "/");
  assert.ok(m.name && m.short_name);
  assert.ok(m.icons.some((i: { sizes: string }) => i.sizes === "512x512"), "a 512px icon for install prompts");
  for (const i of m.icons) assert.ok(existsSync(new URL(`../public${i.src}`, import.meta.url)), i.src);
});
