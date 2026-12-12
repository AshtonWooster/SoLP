// The GM screen's "Needs you" tray (shared/gmInbox.ts), Ask the GM (shared/questions.ts) and acting
// on several tokens at once (shared/groupActions.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character } from "../shared/character.ts";
import { applyAction, type Actor } from "../shared/engine.ts";
import { inboxCounts, inboxItems, waitingFor } from "../shared/gmInbox.ts";
import { groupActions, MAX_GROUP } from "../shared/groupActions.ts";
import { MAX_WAITING_PER_PLAYER } from "../shared/questions.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableState, Token } from "../shared/types.ts";
import { undoable, undoLabel } from "../shared/usability.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "ann1" };
const bo: Actor = { uid: "bo", role: "player", displayName: "bo1" };
const res = () => ({ hp: 10, maxHp: 20, stagger: 5, maxStagger: 8, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 });
const tok = (id: string, name: string, side: Token["side"], ownerId?: string): Token => ({ id, name, side, x: 0, y: 0, color: "#fff", resources: res(), ...(ownerId ? { ownerId } : {}) });
const table = (): TableState => ({
  map: { width: 10, height: 10 },
  tokens: { a: tok("a", "Mira", "player", "ann"), b: tok("b", "Dov", "player", "bo"), t1: tok("t1", "Thug", "enemy"), t2: tok("t2", "Thug 2", "enemy") },
  log: [],
});

test("a player asks the GM; the GM answers; only the asker's phone gets it", () => {
  const t = table();
  assert.equal(applyAction(t, { type: "askGm", text: "  Can I clash   the second die? " }, ann), true);
  const q = t.questions![0];
  assert.equal(q.who, "Mira");
  assert.equal(q.text, "Can I clash the second die?");
  // Nothing about it goes in the shared log.
  assert.deepEqual(t.log, []);
  assert.deepEqual(tableForPlayers(t, { viewer: "ann" }).questions?.map((x) => x.id), [q.id]);
  assert.equal(tableForPlayers(t, { viewer: "bo" }).questions, undefined);
  assert.equal(tableForPlayers(t, {}).questions, undefined, "the board gets none");
  assert.throws(() => applyAction(t, { type: "answerGm", questionId: q.id, answer: "Yes" }, bo), /GM only/);
  applyAction(t, { type: "answerGm", questionId: q.id, answer: "Yes" }, gm);
  assert.equal(t.questions![0].answer, "Yes");
  assert.throws(() => applyAction(t, { type: "dismissQuestion", questionId: q.id }, bo), /someone else/);
  applyAction(t, { type: "dismissQuestion", questionId: q.id }, ann);
  assert.equal(t.questions, undefined);
});

test("questions: empty ones are refused, GMs don't ask, and a player can't flood the GM", () => {
  const t = table();
  assert.throws(() => applyAction(t, { type: "askGm", text: "   " }, ann), /Write a question/);
  assert.throws(() => applyAction(t, { type: "askGm", text: "Hi" }, gm), /Players ask/);
  for (let i = 0; i < MAX_WAITING_PER_PLAYER; i++) applyAction(t, { type: "askGm", text: `Q${i}` }, ann);
  assert.throws(() => applyAction(t, { type: "askGm", text: "One more" }, ann), /hasn't answered/);
  // Another player still can.
  applyAction(t, { type: "askGm", text: "Mine" }, bo);
  // Answering isn't something Undo takes back (the player has already seen it).
  assert.equal(undoable("answerGm"), false);
  assert.equal(undoable("askGm"), false);
});

test("the tray lists everything waiting, oldest first, and counts each kind", () => {
  const t = table();
  t.questions = [{ id: "q1", uid: "ann", who: "Mira", text: "Locked?", at: 300 }, { id: "q2", uid: "bo", who: "Dov", text: "Old", at: 50, answer: "No" }];
  t.crafts = [
    { id: "c1", uid: "ann", who: "Mira", schematicId: "s", templateId: "x", name: "Harpoon", state: "asked", at: 100 },
    { id: "c2", uid: "ann", who: "Mira", schematicId: "s", templateId: "x", name: "Done one", state: "done", at: 10 },
  ];
  t.transfers = [{ id: "tr", from: "bo", to: "ann", itemId: "i", itemName: "Medkit", count: 1, at: 200 }];
  const characters = {
    ann: { name: "Mira", updatedAt: 250, primary: { justice: 2 }, secondary: {}, pendingEdits: { stats: { primary: { justice: 3 } } } } as unknown as Character,
  };
  const items = inboxItems({
    table: t,
    characters,
    name: (uid) => (uid === "bo" ? "Dov" : "Mira"),
    notices: [{ tokenId: "a", who: "Mira", label: "a loose brick", need: 14, itemId: "brick" }],
  });
  assert.deepEqual(items.map((i) => i.kind), ["craft", "trade", "edit", "question", "notice"]);
  assert.equal(items[1].text, "gives Medkit to Mira");
  assert.match(items[2].detail!, /Justice: 2 → 3/);
  assert.deepEqual(inboxCounts(items), { craft: 1, trade: 1, edit: 1, question: 1, notice: 1 });
  assert.equal(new Set(items.map((i) => i.key)).size, items.length, "keys are unique");
  assert.equal(inboxItems({ table: table(), name: () => "" }).length, 0);
});

test("how long something has waited", () => {
  assert.equal(waitingFor(0, 1000), "now");
  assert.equal(waitingFor(1000, 1000 + 4 * 60000), "4m");
  assert.equal(waitingFor(1000, 1000 + 3 * 3600000), "3h");
  assert.equal(waitingFor(Number.MAX_SAFE_INTEGER, 5), "now");
});

test("several tokens at once: damage, heal and status, as one action and one Undo step", () => {
  const t = table();
  applyAction(t, { type: "groupAct", tokenIds: ["t1", "t2", "nope"], op: { kind: "damage", hp: 4, stagger: 9 } }, gm);
  assert.equal(t.tokens.t1.resources.hp, 6);
  assert.equal(t.tokens.t2.resources.stagger, 0, "never below 0");
  assert.equal(t.tokens.t2.status?.staggered, true, "the usual rules follow");
  applyAction(t, { type: "groupAct", tokenIds: ["t1"], op: { kind: "heal", hp: 50 } }, gm);
  assert.equal(t.tokens.t1.resources.hp, 20, "healing stops at the maximum");
  applyAction(t, { type: "groupAct", tokenIds: ["t1", "t2"], op: { kind: "status", defId: "burn", name: "Burn", count: 2 } }, gm);
  applyAction(t, { type: "groupAct", tokenIds: ["t1"], op: { kind: "status", defId: "burn", name: "Burn", count: 1 } }, gm);
  assert.equal(t.tokens.t1.effects?.[0].count, 3, "stacks add up on the same status");
  assert.equal(t.tokens.t2.effects?.[0].defId, "burn");
  assert.equal(undoable("groupAct"), true);
  assert.equal(undoLabel("groupAct"), "change to several tokens");
  assert.throws(() => applyAction(t, { type: "groupAct", tokenIds: ["t1"], op: { kind: "remove" } }, ann), /GM only/);
});

test("several tokens at once: hide skips players and fighters, remove takes them off", () => {
  const t = table();
  t.combat = { order: [{ tokenId: "t2" }] } as unknown as TableState["combat"];
  const acts = groupActions(t, ["a", "t1", "t2"], { kind: "hide", hidden: true }, () => "x");
  assert.deepEqual(acts, [{ type: "setTokenHidden", tokenId: "t1", hidden: true }]);
  delete t.combat;
  applyAction(t, { type: "groupAct", tokenIds: ["t1", "t2"], op: { kind: "remove" } }, gm);
  assert.deepEqual(Object.keys(t.tokens).sort(), ["a", "b"]);
  assert.throws(() => groupActions(t, [], { kind: "remove" }, () => "x"), /Pick some/);
  assert.throws(() => groupActions(t, ["a"], { kind: "status", name: "", count: 1 }, () => "x"), /Pick a status/);
  const many = Array.from({ length: MAX_GROUP + 5 }, (_, i) => `t${i}`);
  for (const id of many) t.tokens[id] = tok(id, id, "enemy");
  assert.equal(groupActions(t, many, { kind: "remove" }, () => "x").length, MAX_GROUP);
});
