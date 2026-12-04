// The GM remote's actions (shared/remote.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nudgeAction, quickPopup, remoteTokens } from "../shared/remote.ts";
import { applyAction, newTable } from "../shared/engine.ts";
import type { TableState, Token } from "../shared/types.ts";

const res = { hp: 20, maxHp: 30, stagger: 5, maxStagger: 15, light: 3, maxLight: 3, sanity: 0, maxSanity: 45 };
const tok = (id: string, name: string, side: Token["side"], extra: Partial<Token> = {}) => ({ id, name, side, x: 0, y: 0, color: "#fff", resources: { ...res }, ...extra }) as Token;

test("Health and Stagger change by a step, kept between 0 and the maximum", () => {
  const t = tok("a", "A", "enemy");
  assert.deepEqual(nudgeAction(t, "hp", -5), { type: "setResources", tokenId: "a", patch: { hp: 15 } });
  assert.deepEqual(nudgeAction(t, "hp", 50), { type: "setResources", tokenId: "a", patch: { hp: 30 } });
  assert.deepEqual(nudgeAction(t, "stagger", -10), { type: "setResources", tokenId: "a", patch: { stagger: 0 } });
  // Nothing to change at the ends.
  assert.equal(nudgeAction({ ...t, resources: { ...res, hp: 30 } }, "hp", 1), undefined);
  assert.equal(nudgeAction({ ...t, resources: { ...res, stagger: 0 } }, "stagger", -1), undefined);
  // Above the maximum (an override): lowering still works, raising doesn't push it further.
  assert.deepEqual(nudgeAction({ ...t, resources: { ...res, hp: 40 } }, "hp", -1), { type: "setResources", tokenId: "a", patch: { hp: 39 } });
  assert.equal(nudgeAction({ ...t, resources: { ...res, hp: 40 } }, "hp", 1), undefined);
});

test("the host applies the remote's change like the GM screen's", () => {
  const table: TableState = newTable();
  table.tokens = { a: tok("a", "A", "enemy") };
  const gm = { uid: "gm", role: "gm" as const, displayName: "GM" };
  assert.equal(applyAction(table, nudgeAction(table.tokens.a, "hp", -20)!, gm), true);
  assert.equal(table.tokens.a.resources.hp, 0);
  assert.equal(table.tokens.a.status?.knockedOut, true);
  // A player can't send it.
  assert.throws(() => applyAction(table, nudgeAction(table.tokens.a, "hp", 5)!, { uid: "p", role: "player", displayName: "P" }));
});

test("in combat the list starts from whoever's turn it is; otherwise players first, by name", () => {
  const table: TableState = newTable();
  table.tokens = { e: tok("e", "Zed", "enemy"), p: tok("p", "Bea", "player"), q: tok("q", "Ann", "player"), x: tok("x", "Ace", "enemy") };
  assert.deepEqual(remoteTokens(table).map((t) => t.id), ["q", "p", "x", "e"]);
  table.combat = { round: 1, turn: 1, phase: "actions", movementLeft: 0, pages: {}, order: [{ tokenId: "e" }, { tokenId: "p" }, { tokenId: "x" }] } as unknown as TableState["combat"];
  assert.deepEqual(remoteTokens(table).map((t) => t.id), ["p", "x", "e", "q"]);
});

test("a quick popup needs a title or text, and goes to everyone", () => {
  assert.equal(quickPopup("  ", " "), undefined);
  assert.deepEqual(quickPopup(" The  lights go out ", ""), { type: "sendPopup", title: "The lights go out" });
  const a = quickPopup("", "x".repeat(900))!;
  assert.equal(a.text!.length, 500);
  assert.equal("to" in a, false);
});
