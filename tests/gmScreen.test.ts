// The GM screen's Game Mode / Edit Mode, its tool rail and the map editor page. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fitZoom, gmMode, railFitColumns, railHeight, railPopupShift, RAIL_POPUP_MARGIN, type RailItem } from "../src/components/gmScreen.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";
import { assetRows } from "../shared/libraryAssets.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("Game Mode by default; ?mode=edit and old map editor links open Edit Mode", () => {
  assert.equal(gmMode(new URLSearchParams("")), "game");
  assert.equal(gmMode(new URLSearchParams("mode=edit")), "edit");
  assert.equal(gmMode(new URLSearchParams("mode=edit&map=abc")), "edit");
  assert.equal(gmMode(new URLSearchParams("tab=maps")), "edit", "bookmarks to the old Map editor tab still work");
  assert.equal(gmMode(new URLSearchParams("mode=nonsense")), "game");
});

test("a rail menu stays level with its button when it fits, and moves up just enough when it doesn't", () => {
  // Fits: no move.
  assert.equal(railPopupShift(100, 300, 768), 0);
  // The lowest button (near the bottom): moved up so its bottom sits the margin above the window's edge.
  const shift = railPopupShift(700, 400, 768);
  assert.equal(700 + shift + 400, 768 - RAIL_POPUP_MARGIN);
  // Taller than the window: its top (and close button) stays in view; its body scrolls.
  assert.equal(70 + railPopupShift(70, 2000, 768), RAIL_POPUP_MARGIN);
  // Never moves down.
  assert.ok(railPopupShift(0, 100, 768) <= 0);
});

test("the tool rail keeps one column while it fits, then two, then three on a short window", () => {
  // Game Mode's rail: 18 tools at 40px in six groups, 5 dividers at 5px, 6px apart, 14px of padding and border.
  const groups = [1, 5, 5, 2, 3, 2];
  const items: RailItem[] = groups.flatMap((n, i) => [...(i ? [{ height: 5, sep: true }] : []), ...Array.from({ length: n }, () => ({ height: 40 }))]);
  const tall = 18 * 40 + 5 * 5 + 6 * 22 + 14;
  assert.equal(railHeight(items, 1, 6, 14), tall);
  // Two columns: each group's tools pair up, a divider keeps a row of its own.
  assert.equal(railHeight(items, 2, 6, 14), 11 * 40 + 5 * 5 + 6 * 15 + 14);
  assert.equal(railHeight(items, 3, 6, 14), 8 * 40 + 5 * 5 + 6 * 12 + 14);
  assert.equal(railFitColumns(items, 6, 14, tall), 1, "exactly fits");
  assert.equal(railFitColumns(items, 6, 14, 1000), 1, "a tall monitor keeps one column");
  assert.equal(railFitColumns(items, 6, 14, tall - 1), 2, "one pixel short");
  assert.equal(railFitColumns(items, 6, 14, 580), 2, "a 1366×768 laptop");
  assert.equal(railFitColumns(items, 6, 14, 470), 3, "a short window (1440×560)");
  assert.equal(railFitColumns(items, 6, 14, 200), 3, "never more than three");
  // Before it's measured, or with nothing on it, it stays as it was.
  assert.equal(railFitColumns(items, 6, 14, 0), 1);
  assert.equal(railFitColumns([], 6, 14, 100), 1);
});

test("Edit Mode opens each map zoomed to fill its space, in steps it can always fit", () => {
  // 16×10 tiles at 44px = 704×440: twice the room → 2x.
  assert.equal(fitZoom(1408, 880, 16, 10), 2);
  // Rounded down, so it never spills over.
  assert.equal(fitZoom(900, 600, 16, 10), 1.2);
  assert.ok(fitZoom(900, 600, 16, 10) * 16 * 44 <= 900);
  // Limited to the editor's zoom range, and safe before the space is measured.
  assert.equal(fitZoom(100, 100, 100, 100), 0.4);
  assert.equal(fitZoom(10000, 10000, 4, 4), 2.4);
  assert.equal(fitZoom(0, 0, 16, 10), 1);
});

test("labels under the GM tools: an account setting, off by default", () => {
  assert.equal(DEFAULT_PREFS.railLabels, false);
  assert.equal(prefsOf({ railLabels: true }).railLabels, true);
  assert.equal(prefsOf({ railLabels: "yes" }).railLabels, false);
  assert.match(read("src/screens/Account.tsx"), /\["railLabels", "Labels under the GM tools"/);
  assert.match(read("firestore.rules"), /p\.get\("railLabels", false\) is bool/);
  // Both rails (Game Mode and Edit Mode) go through Rail, which adds the class.
  assert.match(read("src/components/RailMenu.tsx"), /railLabels \? " labelled" : ""/);
  assert.match(read("src/screens/Gm.tsx"), /<Rail label="Table tools">/);
  assert.match(read("src/components/maps/MapEditor.tsx"), /<Rail label="Map editor tools"/);
  assert.match(read("src/styles.css"), /\.gm-toolbar\.labelled \.rail-btn > \.rail-tip \{\s*position: static;/);
});

test("the GM header switches Game Mode and Edit Mode instead of a Map editor tab", () => {
  const gm = read("src/screens/Gm.tsx");
  assert.match(gm, /<ModeToggle mode=\{mode\} onMode=\{setMode\} \/>/);
  assert.doesNotMatch(gm, /gm-tabs/);
  assert.match(gm, /<MapWorkspace/, "Edit Mode is the map editor, on the same screen");
});

test("the GM's map has zoom, Pan and Reset view as icons over it, beside the layer switch", () => {
  const gm = read("src/screens/Gm.tsx");
  assert.match(gm, /<MapView\s+key=\{[^}]+\}\s+overlay\s+corner=\{\s*<LayerSwitch/);
  const view = read("src/components/maps/MapView.tsx");
  for (const name of ["Zoom out", "Zoom in", "Pan", "Reset view"]) assert.match(view, new RegExp(`aria-label="${name}"`), name);
  // The board and phones keep the bar above their map.
  assert.match(read("src/screens/Board.tsx"), /<MapView key=\{table\.map\.id \?\? ""\}>/);
});

test("the map editor from the game page is its own page with the top bar", () => {
  assert.match(read("src/main.tsx"), /<Route path="\/games\/:id\/maps" element=\{authed\(<MapsPage \/>\)\} \/>/);
  // The game shell brings the top bar (and the game rail) to every game page.
  assert.match(read("src/screens/MapsPage.tsx"), /<GameShell gameId=/);
  assert.match(read("src/components/shell/GameShell.tsx"), /<TopBar \/>/);
  assert.match(read("src/screens/GamePage.tsx"), /to=\{`\/games\/\$\{id\}\/maps`\}/);
  const rows = assetRows("g1", "map", { table: { map: { id: "m1", name: "Hall", width: 4, height: 4 }, tokens: {}, log: [] } as never });
  assert.equal(rows[0].href, "/games/g1/maps?map=m1");
});

test("the GM screen fits the window: no page scroll on a laptop", () => {
  const css = read("src/styles.css");
  assert.match(css, /\.gm\.gm-edit \{[^}]*height: 100dvh/);
  assert.match(css, /\.gm\.gm-table, \.gm\.gm-edit \{ overflow: clip; \}/);
  // A rail too tall for the window turns into two columns (RailMenu.tsx) instead of shrinking its buttons.
  assert.match(css, /\.gm-toolbar\.two-col \{ display: grid;/);
  assert.match(css, /\.gm-toolbar\.two-col\.three-col \{ grid-template-columns: repeat\(3, auto\); \}/);
  assert.match(read("src/components/RailMenu.tsx"), /railFitColumns\(/);
});
