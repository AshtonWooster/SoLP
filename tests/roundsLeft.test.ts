// Hand-tracked effects that wear off after a number of rounds (Effect.roundsLeft). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor } from "../shared/engine.ts";
import { effectDetailLines } from "../shared/statusIcons.ts";
import type { TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const token = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, side, x, y: 2, color: "#fff",
  resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
  ...extra,
});

function fight() {
  const t: TableState = { map: { name: "m", width: 10, height: 5 }, tokens: { a: token("a", "enemy", 1, { justice: 100 }), b: token("b", "enemy", 3, { justice: -100 }) }, log: [] };
  const act = (a: Parameters<typeof applyAction>[1]) => applyAction(t, a, gm, { loadout: () => undefined });
  return { t, act };
}

test("a note with rounds left counts down at each round's end and comes off at 0; others stay", () => {
  const { t, act } = fight();
  act({ type: "setEffects", tokenId: "a", effects: [
    { id: "x", name: "Blinded", count: 1, description: "", roundsLeft: 2 },
    { id: "y", name: "Marked", count: 1, description: "" },
  ] });
  assert.equal(t.tokens.a.effects![0].roundsLeft, 2);
  act({ type: "startCombat", tokenIds: ["a", "b"] });
  const round = () => {
    const r = t.combat!.round;
    for (let i = 0; i < 10 && t.combat!.round === r; i++) act({ type: "endTurn" });
  };
  round();
  assert.equal(t.tokens.a.effects!.find((e) => e.id === "x")?.roundsLeft, 1);
  round();
  assert.deepEqual(t.tokens.a.effects!.map((e) => e.id), ["y"], "Blinded wore off; Marked stays");
  assert.ok(t.log.some((l) => l.includes("a's Blinded wore off")));
});

test("rounds left are cleaned: whole numbers 1 to 99, never on automated effects", () => {
  const { t, act } = fight();
  act({ type: "setEffects", tokenId: "a", effects: [
    { id: "x", name: "A", count: 1, description: "", roundsLeft: 250 },
    { id: "y", name: "B", count: 1, description: "", roundsLeft: -2 },
    { id: "z", name: "Burn", count: 1, description: "", defId: "burn", roundsLeft: 3 },
  ] });
  assert.deepEqual(t.tokens.a.effects!.map((e) => e.roundsLeft), [99, undefined, undefined]);
});

test("players see how long a note has left", () => {
  assert.deepEqual(effectDetailLines({ roundsLeft: 3 }), ["Wears off in 3 rounds"]);
  assert.deepEqual(effectDetailLines({ roundsLeft: 1 }), ["Wears off at the end of this round"]);
  assert.deepEqual(effectDetailLines({}), []);
});
