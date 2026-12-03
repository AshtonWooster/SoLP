// The design foundations: self-hosted theme fonts, the first paint, and the shape tokens every theme sets.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_THEME, THEMES } from "../shared/account.ts";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const styles = read("src/styles.css");
const themes = read("src/themes.css");
const fonts = read("src/fonts.css");

test("every font a theme names is served from SoLP itself, not Google", () => {
  const faces = new Set([...fonts.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]));
  const named = new Set<string>();
  for (const m of themes.matchAll(/--f-(?:display|body|num): "([^"]+)"/g)) named.add(m[1]);
  assert.ok(named.size >= 10, "found the themes' font names");
  for (const f of named) assert.ok(faces.has(f), `${f} has an @font-face`);
  for (const m of fonts.matchAll(/url\((\/fonts\/[^)]+)\)/g)) assert.ok(existsSync(new URL(`../public${m[1]}`, import.meta.url)), m[1]);
  for (const src of [styles, themes, fonts, read("src/theme.ts"), read("index.html")]) assert.doesNotMatch(src, /fonts\.googleapis|fonts\.gstatic/);
});

test("the page paints the saved theme's background before the app loads", () => {
  const html = read("index.html");
  for (const t of THEMES) assert.match(html, new RegExp(`\\b${t}: "#[0-9a-f]{6}"`), t);
  assert.match(html, new RegExp(`var t = "${DEFAULT_THEME}"`));
});

test("every theme sets the shape tokens, and the base rules use them", () => {
  for (const t of ["--r-panel", "--r-ctl", "--r-sm", "--r-pill", "--on-accent"]) assert.match(styles, new RegExp(`${t}:`), t);
  for (const t of THEMES) assert.match(themes, new RegExp(`:root\\[data-theme="${t}"\\] \\{[^}]*--on-accent:`), t);
  // Pills are a token, so the square-cut themes can square them off.
  assert.doesNotMatch(styles, /border-radius: 999px/);
});

test("anything that moves honours reduce motion", () => {
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after/);
});

test("controls use drawn icons, not emoji, and the icons size with their text", () => {
  assert.match(styles, /svg\.lucide \{[^}]*width: 1\.1em/);
  assert.match(styles, /:focus-visible \{ outline: 2px solid var\(--accent\)/);
  const files = ["src/screens/Gm.tsx", "src/screens/Npcs.tsx", "src/components/maps/MapsList.tsx", "src/components/library/LibraryParts.tsx", "src/components/player/LorCard.tsx", "src/components/player/PageCard.tsx"];
  for (const f of files) assert.doesNotMatch(read(f), /[🗑✎📜🎵⚔➶⚡]/u, f);
});
