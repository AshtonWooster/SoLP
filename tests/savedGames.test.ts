// Saved games from every alpha (tests/fixtures/saves) still load and play with today's code.
// Run with `npm run test:engine`. "Don't break saved games": if one of these fails, the change
// would break games people already have.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Character, ItemTemplate } from "../shared/character.ts";
import { applyAction } from "../shared/engine.ts";
import { cleanEffect } from "../shared/effects.ts";
import { upgradeTable } from "../shared/mapEditor.ts";
import { playerView } from "../shared/maps.ts";
import { blankCharacter, characterChecks, cleanDeck, cleanTemplate, linkInventory } from "../shared/ruleset.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableState } from "../shared/types.ts";

const DIR = "tests/fixtures/saves";
const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
const gm = { uid: "gm", role: "gm" as const, displayName: "GM" };

test("there's a saved game for every alpha", () => {
  for (const v of ["v0.1.0", "v0.1.1", "v0.2.0", "v0.3.0", "v0.4.0", "v0.5.0"]) assert.ok(files.includes(`${v}-alpha.json`), v);
});

for (const file of files) {
  const save = JSON.parse(readFileSync(`${DIR}/${file}`, "utf8")) as { table: TableState; character: Character; item: ItemTemplate; effect: unknown };

  test(`${file}: the table opens, players get their copy, and play goes on`, () => {
    const table = upgradeTable(structuredClone(save.table));
    const ids = Object.keys(table.tokens);
    assert.ok(ids.length > 0, "tokens survive");
    assert.ok(table.map, "the map survives");
    // What phones and the board get.
    const forPlayers = tableForPlayers(table);
    assert.ok(playerView(forPlayers, "p1"));
    // The combat saved mid-turn carries on, then ends.
    if (table.combat) {
      assert.doesNotThrow(() => applyAction(table, { type: "endTurn" } as never, gm));
      assert.equal(applyAction(table, { type: "endCombat" } as never, gm), true);
      assert.equal(table.combat, undefined);
    }
    // A fresh fight with today's rules.
    assert.equal(applyAction(table, { type: "move", tokenId: ids[0], x: 1, y: 1 }, gm), true);
    assert.equal(applyAction(table, { type: "startCombat", tokenIds: ids }, gm), true);
    assert.ok(table.combat);
    // And it still saves (Firestore takes plain JSON, no undefined).
    assert.doesNotThrow(() => JSON.stringify(table));
  });

  test(`${file}: the character sheet, its inventory and the libraries load`, () => {
    // How the sheet screen opens a saved sheet (src/screens/CharacterSheet.tsx).
    const c: Character = { ...blankCharacter("p1", "x"), ...structuredClone(save.character) };
    assert.equal(c.name, "Roland");
    assert.ok(Array.isArray(characterChecks(c)));
    assert.ok(Array.isArray(cleanDeck(c)));
    const item = cleanTemplate(save.item);
    assert.equal(item?.name, "Healing Ampoule");
    const linked = linkInventory(c, { ampoule: item! });
    assert.equal(linked.inventory.items[0].name, "Healing Ampoule");
    assert.equal(linked.inventory.items[0].count, 2);
    assert.equal(cleanEffect(save.effect).name, "Grit");
  });
}
