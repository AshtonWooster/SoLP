// The front page and game menu's per-theme layouts (src/themes-menus.css). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { soonestSession } from "../shared/sessions.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../src/themes-menus.css");
const EXTRAS = [".home-ring", ".home-stats", ".game-tile-flap", ".home-preview", ".game-you", ".game-you-band", ".topbar-clock"];

test("the menu styles load after the themes they build on", () => {
  const main = read("../src/main.tsx");
  const themes = main.indexOf('import "./themes.css";');
  const menus = main.indexOf('import "./themes-menus.css";');
  assert.ok(themes > 0 && menus > themes);
});

test("the extra menu pieces are hidden unless a theme draws them", () => {
  const hidden = css.match(/^([^{\n]+)\{ display: none; \}/m);
  assert.ok(hidden, "one rule hides them all");
  for (const piece of EXTRAS) assert.ok(hidden![1].includes(piece), `${piece} is hidden by default`);
  // Any rule that shows a piece again belongs to one theme.
  for (const rule of css.matchAll(/^([^{}\n]+)\{[^}]*display: (?:block|flex|grid)/gm)) {
    const sel = rule[1];
    if (!EXTRAS.some((p) => sel.includes(p))) continue;
    assert.match(sel, /data-theme="(library|reception|limbus|facility|backstreets|daylight)"/, `${sel.trim()} is scoped to a theme`);
  }
  // Every theme draws its own front page and menu.
  for (const theme of ["library", "reception", "limbus", "facility", "backstreets", "daylight"]) {
    assert.ok(css.includes(`:root[data-theme="${theme}"] .game-tile`), `${theme} styles the game tiles`);
    assert.ok(css.includes(`:root[data-theme="${theme}"] .game-you {`), `${theme} styles your character`);
  }
});

test("every menu animation has keyframes, so Reduce motion's rule can stop it", () => {
  const used = new Set([...css.matchAll(/animation:\s*([a-z-]+)/g)].map((m) => m[1]));
  const defined = new Set([...css.matchAll(/@keyframes ([a-z-]+)/g)].map((m) => m[1]));
  for (const name of used) assert.ok(defined.has(name), `${name} is defined here`);
  assert.match(read("../src/styles.css"), /:root\[data-motion="reduced"\] \*/);
});

test("the pages draw the pieces the themes style, from data they already load", () => {
  const home = read("../src/screens/Home.tsx");
  for (const cls of ["home-ring", "home-stats", "game-tile-flap", "home-preview"]) assert.ok(home.includes(`"${cls}"`), cls);
  const game = read("../src/screens/GamePage.tsx");
  assert.ok(game.includes('className="game-you"'));
  // Backstreets' shutters print each main door's name, so every banner carries one.
  assert.equal((game.match(/className="big-button banner[^"]*"[^>]*data-label="[^"]+"/g) ?? []).length, (game.match(/className="big-button banner/g) ?? []).length, "every banner has a label");
  assert.equal((game.match(/data-kind="(prep|collection|system)"/g) ?? []).length, (game.match(/className="big-button secondary"/g) ?? []).length, "every tool has a kind");
  assert.match(read("../src/components/TopBar.tsx"), /theme === "reception" && <ConsoleClock \/>/);
});

test("the soonest session is the earliest one still ahead, across every game", () => {
  const at = (h: number) => ({ id: String(h), title: "", at: h });
  assert.equal(soonestSession([], 10), undefined);
  assert.equal(soonestSession([{}, { nextSession: at(5) }], 10), undefined, "past sessions don't count");
  assert.deepEqual(soonestSession([{ nextSession: at(40) }, { nextSession: at(20) }, {}, { nextSession: at(30) }], 10), at(20));
});

test("Limbus keeps the Your games link above the game's huge title", () => {
  assert.match(read("../src/screens/GamePage.tsx"), /className="page-crumbs game-back"/);
  assert.match(css, /:root\[data-theme="limbus"\] \.game-back \{[^}]*position: relative; z-index: 1;/);
});

test("Library Hall's shimmer on Run the game plays only when you point at it", () => {
  const door = ':root[data-theme="library"] .big-button.banner:not(.secondary)';
  const rules = [...css.matchAll(/^([^{}\n]+)\{([^}]*)\}/gm)].filter(([, sel]) => sel.includes(door));
  for (const [, sel, body] of rules) {
    if (!/animation:/.test(body)) continue;
    assert.match(sel, /:hover/, "the shimmer waits for a hover");
    assert.doesNotMatch(body, /infinite/, "and crosses once");
  }
  assert.ok(rules.some(([, sel, body]) => sel.includes(":hover") && body.includes("animation: menu-shimmer-once")), "a hover plays it");
});
