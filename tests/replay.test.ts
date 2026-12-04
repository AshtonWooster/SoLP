// Combat replay (shared/replay.ts): the GM's tab keeps each resolution; the board plays it back
// with only what players saw. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page, PageType } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { playerView } from "../shared/maps.ts";
import { ReplayRecorder, replayTable } from "../shared/replay.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const page = (id: string, type: PageType, dice: Dice[]): Page => ({ id, name: id, kind: "basic", cost: 1, type, dice, effect: "" });
const token = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, side, x, y: 2, color: "#fff",
  resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
  ...extra,
});

/** Roland hits the Rat twice over two rounds, with a recorder listening like the host's. */
function fight(rat: Partial<Token> = {}) {
  const slash = page("slash", "melee", [die("slash", 3)]);
  const table: TableState = {
    map: { name: "Alley", width: 8, height: 5 },
    tokens: { roland: token("roland", "player", 2, { ownerId: "p1", justice: 100 }), rat: token("rat", "enemy", 3, { justice: -100, ...rat }), lurker: token("lurker", "enemy", 7, { hidden: true }) },
    log: [],
  };
  const recorder = new ReplayRecorder();
  const loadout: Loadout = { pages: { slash }, deck: Array(12).fill("slash"), aux: [] };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), onClash: (fx) => recorder.record(table, fx) };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] });
  for (let i = 0; i < 2; i++) {
    const card = table.combat!.decks.roland.hand.find((x) => x.pageId === "slash")!;
    act({ type: "aim", source: "hand", cardId: card.id }, p1);
    act({ type: "slot", targets: ["rat"] }, p1);
    act({ type: "endTurn" }, p1);
    act({ type: "endTurn" });
  }
  act({ type: "endCombat" });
  return { table, recorder };
}
const players = (t: TableState) => tableForPlayers(playerView(t));

test("every resolution of the combat is kept, and the replay has the fighters players saw", () => {
  const { table, recorder } = fight();
  assert.equal(recorder.size, 2);
  const replay = recorder.build(table, players, 1000)!;
  assert.equal(replay.endedAt, 1000);
  assert.equal(replay.clashes.length, 2);
  assert.deepEqual(Object.keys(replay.tokens).sort(), ["rat", "roland"], "the hidden lurker isn't in it");
  assert.deepEqual(replay.clashes[0].at.rat, { x: 3, y: 2 });
  assert.ok(JSON.stringify(replay).length < 50_000);
});

test("a fighter's secret Health doesn't reach the replay", () => {
  const { table, recorder } = fight({ secret: { hp: true } } as Partial<Token>);
  const replay = recorder.build(table, players)!;
  const after = replay.clashes[0].fx.rounds[0].after?.rat;
  assert.equal(after?.resources.hp, 0, "zeroed like the live table");
  assert.equal(replay.tokens.rat.resources.hp, 0);
});

test("nothing to replay when nothing players could see happened", () => {
  const recorder = new ReplayRecorder();
  assert.equal(recorder.build({ map: { name: "m", width: 2, height: 2 }, tokens: {}, log: [] }, players), undefined);
});

test("the board's replay table stands everyone where they were and plays the resolutions in order", () => {
  const { table, recorder } = fight();
  const replay = recorder.build(table, players)!;
  replay.clashes[1].at.roland = { x: 5, y: 4 };
  assert.equal(replayTable(replay, 0).combat!.fx!.length, 0);
  const t = replayTable(replay, 2);
  assert.equal(t.combat!.fx!.length, 2);
  assert.equal(t.combat!.fxSeq, t.combat!.fx![1].id);
  assert.deepEqual([t.tokens.roland.x, t.tokens.roland.y], [5, 4]);
  assert.equal(replay.clashes[1].at.roland.x, 5, "the saved replay isn't changed");
});
