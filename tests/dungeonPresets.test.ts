// Dungeon generator presets. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_DUNGEON } from "../shared/dungeon.ts";
import { cleanPresets, mapPresets, MAX_PRESETS, presetCode, readPresetCode, savePreset } from "../shared/dungeonPresets.ts";
import type { MapInfo } from "../shared/types.ts";

const recipe = { options: { ...DEFAULT_DUNGEON, seed: 42 }, style: "cave", traps: 3, floor: 2, floors: 3 };

test("a preset's code reads back to the same preset, without the floor it was made on", () => {
  const code = presetCode({ name: "Goblin warren ✦", recipe });
  assert.match(code, /^SOLP-DUNGEON:/);
  const back = readPresetCode(`  ${code.slice(0, 20)}\n${code.slice(20)}  `);
  assert.equal(back?.name, "Goblin warren ✦");
  assert.equal(back?.recipe.style, "cave");
  assert.equal(back?.recipe.traps, 3);
  assert.equal(back?.recipe.floors, 3);
  assert.equal(back?.recipe.floor, undefined);
  assert.equal(back?.recipe.options.seed, 42);
});

test("junk codes and junk saved presets are refused", () => {
  assert.equal(readPresetCode("hello"), undefined);
  assert.equal(readPresetCode("SOLP-DUNGEON:!!!"), undefined);
  assert.equal(readPresetCode("SOLP-DUNGEON:" + btoa("{}")), undefined);
  assert.deepEqual(cleanPresets("nope"), []);
  assert.deepEqual(cleanPresets([{ name: "", recipe }, { name: "x" }, null]), []);
});

test("saving keeps one preset per name, newest first, up to the cap", () => {
  let list = savePreset([], { name: "A", recipe });
  list = savePreset(list, { name: "B", recipe });
  list = savePreset(list, { name: "A", recipe: { ...recipe, style: "wood" } });
  assert.deepEqual(list.map((p) => p.name), ["A", "B"]);
  assert.equal(list[0].recipe.style, "wood");
  for (let i = 0; i < MAX_PRESETS + 5; i++) list = savePreset(list, { name: `P${i}`, recipe });
  assert.equal(list.length, MAX_PRESETS);
  assert.equal(cleanPresets(list).length, MAX_PRESETS);
});

test("generated maps in the game (a Workshop map included) are offered as presets, each recipe once", () => {
  const map = (name: string, dungeon?: typeof recipe) => ({ name, width: 10, height: 10, ...(dungeon ? { dungeon } : {}) }) as unknown as MapInfo;
  const list = mapPresets([map("Crypt, floor 1", { ...recipe, floor: 1 }), map("Crypt, floor 2", { ...recipe, floor: 2 }), map("Town"), undefined]);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Crypt");
});
