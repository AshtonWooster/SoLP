// The usability fixes (design/usability-audit.md): the pure parts behind each one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, newTable } from "../shared/engine.ts";
import type { Actor } from "../shared/core.ts";
import { parseDice, rollDice } from "../shared/dice.ts";
import { diceText, printDeck } from "../shared/printSheet.ts";
import { blankCharacter } from "../shared/ruleset.ts";
import {
  cleanErrorMessage,
  handedOver,
  phoneLog,
  phoneTurnOrder,
  setupSteps,
  toggleHidden,
  undoable,
  undoLabel,
  UndoStack,
  visibleGames,
} from "../shared/usability.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "Ann" };

test("errors lose their status and Firebase codes", () => {
  assert.equal(cleanErrorMessage("No game with that invite code. [404]"), "No game with that invite code.");
  assert.equal(cleanErrorMessage("Only the GM can do that. (functions/permission-denied)."), "Only the GM can do that.");
  assert.equal(cleanErrorMessage("Firebase: Error (auth/network-request-failed)."), "Error");
  assert.equal(cleanErrorMessage(""), "Something went wrong.");
  assert.equal(cleanErrorMessage("Room 101 [is] fine"), "Room 101 [is] fine");
});

test("the phone's turn order starts with whoever's turn it is and wraps round", () => {
  const tokens = { a: { name: "Ann" }, b: { name: "Bo" }, c: { name: "Cat" } };
  const chips = phoneTurnOrder({ order: [{ tokenId: "a" }, { tokenId: "b" }, { tokenId: "c" }], turn: 1 }, tokens, "a");
  assert.deepEqual(chips.map((c) => c.tokenId), ["b", "c", "a"]);
  assert.equal(chips[0].current, true);
  assert.equal(chips[2].mine, true);
  assert.equal(chips[2].inTurns, 2);
  // Tokens gone from the table (or hidden from players) are skipped; no combat, no row.
  assert.deepEqual(phoneTurnOrder({ order: [{ tokenId: "a" }, { tokenId: "x" }], turn: 0 }, tokens, undefined).map((c) => c.tokenId), ["a"]);
  assert.deepEqual(phoneTurnOrder(undefined, tokens, "a"), []);
});

test("the phone's log is newest first, capped, with detail lines marked", () => {
  const lines = phoneLog(["One.", "  detail", "Two.", ""], 60);
  assert.deepEqual(lines, [
    { text: "Two.", detail: false },
    { text: "detail", detail: true },
    { text: "One.", detail: false },
  ]);
  assert.equal(phoneLog(Array.from({ length: 100 }, (_, i) => `L${i}`), 10).length, 10);
  assert.equal(phoneLog(Array.from({ length: 100 }, (_, i) => `L${i}`), 10)[0].text, "L99");
  assert.deepEqual(phoneLog(undefined), []);
});

test("first-session steps tick from the game, or once the GM opens them", () => {
  const fresh = setupSteps({ players: 0, withCharacters: 0, sessionPlanned: false }, []);
  assert.equal(fresh.length, 6);
  assert.ok(fresh.every((s) => !s.done));
  const later = setupSteps({ players: 2, withCharacters: 1, sessionPlanned: true }, ["map"]);
  const done = Object.fromEntries(later.map((s) => [s.key, s.done]));
  assert.deepEqual(done, { invite: true, characters: false, map: true, enemies: false, session: true, run: false });
  assert.ok(setupSteps({ players: 2, withCharacters: 2, sessionPlanned: false }, ["map", "enemies", "session", "run"]).every((s) => s.done));
});

test("undo keeps the last 10 and says what it takes back", () => {
  const u = new UndoStack<number>(10);
  for (let i = 0; i < 12; i++) u.push(`step ${i}`, i);
  assert.equal(u.size, 10);
  assert.equal(u.next, "step 11");
  assert.equal(u.pop()?.state, 11);
  assert.equal(u.next, "step 10");
  u.clear();
  assert.equal(u.next, undefined);
  assert.equal(u.pop(), undefined);
  assert.equal(undoLabel("move"), "move");
  assert.equal(undoLabel("somethingNew"), "last change");
  // Things that reach outside the table can't be taken back.
  for (const t of ["payQuest", "rest", "sendPopup", "setAhn", "gmRoll"]) assert.equal(undoable(t), false, t);
  for (const t of ["move", "setResources", "removeToken", "endTurn"]) assert.equal(undoable(t), true, t);
});

test("handing over a game swaps the GM, and only to a player in it", () => {
  const game = { gmId: "gm", members: { gm: { displayName: "G", role: "gm" as const }, p1: { displayName: "A", role: "player" as const } } };
  const next = handedOver(game, "p1")!;
  assert.equal(next.gmId, "p1");
  assert.equal(next.members.p1.role, "gm");
  assert.equal(next.members.gm.role, "player");
  assert.equal(next.members.p1.displayName, "A");
  assert.equal(handedOver(game, "gm"), null);
  assert.equal(handedOver(game, "stranger"), null);
});

test("handing over keeps co-GMs as GMs, and works to a co-GM", () => {
  const game = {
    gmId: "gm",
    members: { gm: { displayName: "G", role: "gm" as const }, co: { displayName: "C", role: "gm" as const }, p1: { displayName: "A", role: "player" as const } },
  };
  const toPlayer = handedOver(game, "p1")!;
  assert.deepEqual(Object.fromEntries(Object.entries(toPlayer.members).map(([u, m]) => [u, m.role])), { gm: "player", co: "gm", p1: "gm" });
  const toCo = handedOver(game, "co")!;
  assert.equal(toCo.gmId, "co");
  assert.deepEqual(Object.fromEntries(Object.entries(toCo.members).map(([u, m]) => [u, m.role])), { gm: "player", co: "gm", p1: "player" });
});

test("hidden games stay off the front page until shown", () => {
  const games = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const v = visibleGames(games, ["b"]);
  assert.deepEqual(v.shown.map((g) => g.id), ["a", "c"]);
  assert.deepEqual(v.hidden.map((g) => g.id), ["b"]);
  assert.deepEqual(visibleGames(games, undefined).shown.length, 3);
  assert.deepEqual(toggleHidden(["a"], "b", true), ["a", "b"]);
  assert.deepEqual(toggleHidden(["a", "b"], "a", false), ["b"]);
  assert.deepEqual(toggleHidden(["a"], "a", true), ["a"]);
  assert.equal(toggleHidden(Array.from({ length: 200 }, (_, i) => `g${i}`), "new", true).length, 200);
});

test("dice expressions: read, rolled and written out", () => {
  assert.deepEqual(parseDice("2d6+1"), [
    { sign: 1, count: 2, sides: 6, value: 0 },
    { sign: 1, count: 0, sides: 0, value: 1 },
  ]);
  assert.ok(parseDice("d20"));
  assert.ok(parseDice(" 3d8 + 1d4 - 2 "));
  for (const bad of ["", "abc", "2d", "d1", "101d6", "1d1001", "2d6++1", "2d6; drop"]) assert.equal(parseDice(bad), null, bad);
  const faces = [4, 2];
  const r = rollDice(parseDice("2d6+1")!, () => faces.shift()!);
  assert.equal(r.total, 7);
  assert.equal(r.text, "2d6+1: (4 + 2) + 1 = 7");
  assert.equal(rollDice(parseDice("d20")!, () => 13).text, "1d20: 13");
  assert.equal(rollDice(parseDice("d20-3")!, () => 2).total, -1);
});

test("the GM's public roll goes in the log; players can't use it", () => {
  const t = newTable();
  const before = t.log.length;
  assert.equal(applyAction(t, { type: "gmRoll", expr: "2d6+1", label: "Ambush" }, gm), true);
  assert.equal(t.log.length, before + 1);
  assert.match(t.log.at(-1)!, /^The GM rolls Ambush, 2d6\+1: \(\d \+ \d\) \+ 1 = \d+\.$/);
  assert.throws(() => applyAction(t, { type: "gmRoll", expr: "d20" }, p1));
  assert.throws(() => applyAction(t, { type: "gmRoll", expr: "lots" }, gm));
});

test("the printed deck lists each Page once, from the character's gear", () => {
  const c = blankCharacter("p1", "Ann");
  const page = { id: "pg", name: "Strike", kind: "basic" as const, cost: 1, type: "melee" as const, effect: "", dice: [{ id: "d", kind: "slash" as const, counter: false, sides: 6, basePower: 1 }] };
  c.weapons = [{ id: "w", name: "Blade", description: "", passives: [], pages: [page], hands: 1 }];
  c.deck = [{ pageId: "pg", copies: 3 }, { pageId: "gone", copies: 2 }, { pageId: "pg2", copies: 0 }];
  assert.deepEqual(printDeck(c), [{ copies: 3, name: "Strike", cost: 1, dice: "Slash 2-7" }]);
  assert.equal(diceText({ ...page, dice: [{ ...page.dice[0], counter: true, kind: "block", sides: 4, basePower: 0 }] }), "Counter Block 1-4");
});
