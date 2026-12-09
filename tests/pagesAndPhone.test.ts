// Page, slider and phone fixes: which Weapon a Page is from, the phone's movement arrows, where an
// effect's hover card goes, and the Counter switch. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blankCharacter, weaponOfPage } from "../shared/ruleset.ts";
import type { Page, Weapon } from "../shared/character.ts";
import type { TableState } from "../shared/types.ts";
import { PAD_DIRS, padSteps } from "../src/components/player/movePad.ts";
import { TIP_WIDTH, tipPosition } from "../src/components/effects/tipPosition.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const page = (id: string): Page => ({ id, name: id, kind: "basic", cost: 1, type: "melee", dice: [], effect: "" });
const weapon = (id: string, name: string, pages: Page[]): Weapon => ({ id, name, hands: 1, description: "", passives: [], pages });

test("a Page names its Weapon only when two or more are equipped", () => {
  const c = blankCharacter("u", "Yuri");
  c.weapons = [weapon("w1", "Ember Knife", [page("k1")])];
  assert.equal(weaponOfPage(c, "k1"), undefined, "one Weapon: every Page is from it");
  c.weapons.push(weapon("w2", "  ", [page("b1")]));
  assert.equal(weaponOfPage(c, "k1"), "Ember Knife");
  assert.equal(weaponOfPage(c, "b1"), "Unnamed equipment");
  assert.equal(weaponOfPage(c, "not-a-weapon-page"), undefined, "Auxiliary and E.G.O. Pages say nothing");
  assert.equal(weaponOfPage(undefined, "k1"), undefined);
});

const table = (tokens: TableState["tokens"]) => ({ map: { width: 5, height: 4 }, tokens }) as unknown as TableState;
const me = { id: "me", x: 0, y: 1 };

test("the phone's arrows are the 8 tiles around you, straight up and down included", () => {
  assert.equal(PAD_DIRS.length, 8);
  const steps = padSteps(table({ me: me as never }), me);
  const up = steps.find((s) => s.dx === 0 && s.dy === -1)!;
  const down = steps.find((s) => s.dx === 0 && s.dy === 1)!;
  assert.deepEqual([up.x, up.y], [0, 0], "up moves straight up, not diagonally");
  assert.deepEqual([down.x, down.y], [0, 2], "down moves straight down");
});

test("arrows off the map or onto someone are off; outside combat the rest are on", () => {
  const steps = padSteps(table({ me: me as never, ghoul: { id: "ghoul", x: 1, y: 1 } as never }), me);
  const at = (dx: number, dy: number) => steps.find((s) => s.dx === dx && s.dy === dy)!.ok;
  assert.equal(at(-1, 0), false, "off the left edge");
  assert.equal(at(1, 0), false, "the ghoul is there");
  assert.equal(at(1, -1), true);
  assert.equal(at(0, 1), true);
});

test("on a turn in combat only the tiles Movement reaches light up", () => {
  const steps = padSteps(table({ me: me as never }), me, new Set(["1,1"]));
  assert.deepEqual(steps.filter((s) => s.ok).map((s) => [s.dx, s.dy]), [[1, 0]]);
});

test("an effect's hover card stays on screen", () => {
  const view = { width: 400, height: 800 };
  assert.deepEqual(tipPosition({ left: 20, top: 100, bottom: 120 }, view), { left: 20, top: 126 }, "under the name");
  assert.equal(tipPosition({ left: 390, top: 100, bottom: 120 }, view).left, 400 - TIP_WIDTH - 8, "pulled in from the right edge");
  assert.equal(tipPosition({ left: -5, top: 100, bottom: 120 }, view).left, 8);
  assert.deepEqual(tipPosition({ left: 20, top: 700, bottom: 720 }, view), { left: 20, bottom: 106 }, "above it near the bottom");
});

test("the Counter toggle is a switch, not a button that looks pressed", () => {
  const src = read("src/components/player/LorCard.tsx");
  assert.match(src, /role="switch"\s+className=\{"die-counter die-switch"/);
  assert.match(src, /aria-checked=\{dice\.counter\}/);
  // The generic .switch class draws a knob of its own on top, which made it look like a button.
  assert.ok(!/die-counter switch/.test(src));
});

test("a Proficiency's Page editor gets the full width", () => {
  assert.match(read("src/styles.css"), /\.prof-page \{[^}]*align-items: stretch/);
});

test("the front page says Seed of Light Project", () => {
  assert.match(read("src/screens/Home.tsx"), />\s*Seed of Light Project\s*</);
});
