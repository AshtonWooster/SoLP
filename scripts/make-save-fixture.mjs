// Makes a saved-game fixture (tests/fixtures/saves) from an old release. Check the release out in a
// worktree, then: node --experimental-strip-types scripts/make-save-fixture.mjs <worktree> <version> <out.json>
import { writeFileSync } from "node:fs";
const [wt, version, out] = process.argv.slice(2);
const engine = await import(`${wt}/shared/engine.ts`);
const ruleset = await import(`${wt}/shared/ruleset.ts`);
const effects = await import(`${wt}/shared/effects.ts`);
const gm = { uid: "gm", role: "gm", displayName: "GM" };
const table = engine.newTable();
const ids = Object.keys(table.tokens ?? {});
const tried = [];
const act = (a) => { try { tried.push([a.type, engine.applyAction(table, a, gm)]); } catch (e) { tried.push([a.type, "threw: " + e.message]); } };
for (const id of ids) act({ type: "move", tokenId: id, x: 3, y: 2 });
act({ type: "startCombat", tokenIds: ids });
const character = ruleset.blankCharacter("p1", "Roland");
character.details.appearance = "A tired Fixer in a black coat.";
character.primary.fortitude = 2;
const item = { ...ruleset.blankTemplate("item"), name: "Healing Ampoule", description: "Restores 10 Health.", stacking: true, maxStack: 3 };
character.inventory.items.push({ ...ruleset.blankTemplate("item"), name: "Healing Ampoule", description: "Restores 10 Health.", id: "inv1", templateId: "ampoule", count: 2, stacking: true, maxStack: 3 });
const effect = { ...effects.blankEffect("passive"), name: "Grit", cost: 1 };
// A round trip through JSON, like Firestore saving and loading it.
writeFileSync(out, JSON.stringify({ version, made: "generated from that version's own code (tests/fixtures/saves/README.md)", tried, table, character, item, effect }, null, 1) + "\n");
console.log(version, ids.length, "tokens", tried.map((t) => t.join(":")).join(" "));
