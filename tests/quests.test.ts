// Quests and clues (shared/quests.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { popupsFor } from "../shared/popups.ts";
import {
  cleanQuest,
  newClue,
  newObjective,
  newQuest,
  payProblem,
  progressLabel,
  publicQuest,
  type Quest,
  questChanges,
  rewardSummary,
  sortQuests,
  withChange,
} from "../shared/quests.ts";
import type { SheetAccess } from "../shared/rewards.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { type GameDoc, playersCanSeeQuests, type TableState } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };

function quest(over: Partial<Quest> = {}): Quest {
  return {
    ...newQuest(1, "The stolen prototype"),
    visibility: "all",
    objectives: [
      { id: "o1", text: "Talk to the workshop owner", done: true },
      { id: "o2", text: "Find the buyer", done: false },
      { id: "o3", text: "Learn the owner sold it himself", done: false, hidden: true },
    ],
    clues: [
      { id: "c1", text: "A receipt from the Thumb", revealed: true },
      { id: "c2", text: "The owner's bank book", image: "https://x/book.png", revealed: false },
    ],
    reward: { itemId: "bandage", itemName: "Bandage", count: 2, ahn: 50 },
    notes: "The owner is lying.",
    log: [
      { at: 1, text: "The party took it on" },
      { at: 2, text: "Done: Learn the owner sold it himself", gmOnly: true },
    ],
    ...over,
  };
}

test("players always see the quest log (no longer a setting)", () => {
  assert.equal(playersCanSeeQuests(undefined), true);
  assert.equal(playersCanSeeQuests({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanSeeQuests({ settings: { playersSeeQuests: false } } as unknown as GameDoc), true);
  assert.equal(playersCanSeeQuests({ settings: { playersSeeQuests: true } } as unknown as GameDoc), true);
});

test("a hidden objective, an unrevealed clue and the GM's notes never reach players", () => {
  const pub = publicQuest(quest());
  assert.deepEqual(
    pub.objectives.map((o) => o.text),
    ["Talk to the workshop owner", "Find the buyer"],
  );
  assert.deepEqual(pub.clues, [{ id: "c1", text: "A receipt from the Thumb" }]);
  assert.equal(pub.reward, "2 Bandage and 50 Ahn", "the reward in words, not the item library id");
  assert.deepEqual(pub.log, [{ at: 1, text: "The party took it on" }], "the GM's own history lines stay theirs");
  const text = JSON.stringify(pub);
  for (const secret of ["sold it himself", "bank book", "book.png", "lying", "bandage\"", "hidden", "notes", "revealed", "gmOnly"]) assert.equal(text.includes(secret), false, `leaked ${secret}`);
});

test("quests are cleaned to their limits: unknown statuses, empty objectives, bad pictures, sharing", () => {
  const q = cleanQuest({
    title: "  ",
    status: "won",
    visibility: "some",
    sharedWith: [],
    objectives: [{ text: "" }, { text: "Go" }],
    clues: [{ text: "" }, { image: "javascript:alert(1)" }, { image: "https://x/a.png" }],
    reward: { ahn: -5 },
  });
  assert.equal(q.title, "New quest");
  assert.equal(q.status, "rumored");
  assert.equal(q.visibility, "gm", "some players, with nobody picked, is the GM's alone");
  assert.deepEqual(q.objectives.map((o) => o.text), ["Go"]);
  assert.deepEqual(q.clues.map((c) => c.image), ["https://x/a.png"]);
  assert.equal(q.reward, undefined);
  assert.equal(newObjective("x").done, false);
  assert.equal(newClue("x").revealed, false, "clues start hidden");
});

test("status changes, ticked objectives and revealed clues log correctly; hidden ones for the GM only", () => {
  const before = quest({ status: "rumored", log: [] });
  const after = withChange(
    before,
    {
      status: "active",
      objectives: before.objectives.map((o) => (o.id === "o2" || o.id === "o3" ? { ...o, done: true } : o)),
      clues: before.clues.map((c) => ({ ...c, revealed: true })),
    },
    10,
  );
  assert.deepEqual(after.log, [
    { at: 10, text: "The party took it on" },
    { at: 10, text: "Done: Find the buyer" },
    { at: 10, text: "Done: Learn the owner sold it himself", gmOnly: true },
    { at: 10, text: "New clue: The owner's bank book" },
  ]);
  assert.equal(after.updatedAt, 10);
  assert.deepEqual(questChanges(after, withChange(after, { status: "done" }, 11), 11), [{ at: 11, text: "Quest done" }]);
  assert.deepEqual(questChanges(after, withChange(after, { status: "failed" }, 11), 11), [{ at: 11, text: "Quest failed" }]);
  assert.deepEqual(questChanges(after, withChange(after, { title: "Renamed", body: "New words" }, 12), 12), [], "writing logs nothing");
  // Showing a hidden objective announces it.
  const shown = withChange(before, { objectives: before.objectives.map((o) => ({ ...o, hidden: false })) }, 13);
  assert.deepEqual(shown.log, [{ at: 13, text: "New objective: Learn the owner sold it himself" }]);
});

/** A host stand-in with players' sheets, as in rewards.test.ts. */
function world() {
  const library: Record<string, ItemTemplate> = { bandage: { name: "Bandage", description: "", kind: "tool", stacking: true, maxStack: 10 } as ItemTemplate };
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = {
    ann: { ahn: 10, inventory: { slotCount: 9, items: [], trinket: null } },
    bo: { ahn: 0, inventory: { slotCount: 9, items: [], trinket: null } },
  };
  const access: SheetAccess = {
    players: () => ["ann", "bo"],
    sheet: (uid) => sheets[uid],
    item: (id) => library[id],
    save: (uid, change: { ahn?: number; items?: InventoryItem[] }) => {
      if (change.ahn !== undefined) sheets[uid].ahn = change.ahn;
      if (change.items) sheets[uid].inventory.items = change.items;
    },
  };
  const ctx: EngineContext = { loadout: () => ({ pages: {}, deck: [], aux: [], stats: { insight: 0 } }), sheets: access };
  const table: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  const held = (uid: string) => sheets[uid].inventory.items.reduce((n, i) => n + (i.templateId === "bandage" ? i.count : 0), 0);
  return { sheets, ctx, table, held };
}

test("a quest's reward pays out once and only once, through popup rewards", () => {
  const w = world();
  const pay = { type: "payQuest" as const, questId: "q1", title: "The stolen prototype", reward: { itemId: "bandage", itemName: "Bandage", count: 2, ahn: 50 } };
  assert.throws(() => applyAction(w.table, pay, ann, w.ctx), /GM/i, "only the GM pays");
  assert.ok(applyAction(w.table, pay, gm, w.ctx));
  assert.deepEqual([w.sheets.ann.ahn, w.sheets.bo.ahn], [60, 50]);
  assert.deepEqual([w.held("ann"), w.held("bo")], [2, 2]);
  // Each player gets a popup saying what they got.
  const popup = popupsFor(w.table, "ann")[0];
  assert.equal(popup.title, "Quest complete: The stolen prototype");
  assert.equal(popup.outcome, "gained");
  // Again: refused, and nobody is paid twice.
  assert.throws(() => applyAction(w.table, pay, gm, w.ctx), /already been paid/);
  assert.deepEqual([w.sheets.ann.ahn, w.sheets.bo.ahn], [60, 50]);
  assert.deepEqual([w.held("ann"), w.held("bo")], [2, 2]);
  // Players never see which quests were paid in the shared table.
  assert.equal("questsPaid" in tableForPlayers(w.table), false);
});

test("a reward goes only to the players a quest is shared with, and a quest with none pays nothing", () => {
  const w = world();
  assert.ok(applyAction(w.table, { type: "payQuest", questId: "q2", title: "Ann's errand", reward: { ahn: 5 }, to: ["ann"] }, gm, w.ctx));
  assert.deepEqual([w.sheets.ann.ahn, w.sheets.bo.ahn], [15, 0]);
  assert.throws(() => applyAction(w.table, { type: "payQuest", questId: "q3", title: "x", reward: {} }, gm, w.ctx), /no reward/);
  assert.throws(() => applyAction(w.table, { type: "payQuest", questId: "../x", title: "x", reward: { ahn: 1 } }, gm, w.ctx), /gone/);
});

test("the reward can be paid only once the quest is done, and not after it's paid", () => {
  assert.equal(payProblem(quest({ status: "active" })), "Mark the quest done first.");
  assert.equal(payProblem(quest({ status: "done" })), "");
  assert.equal(payProblem(quest({ status: "done", paidAt: 5 })), "The reward has already been paid.");
  assert.equal(payProblem(quest({ status: "done", reward: undefined })), "This quest has no reward.");
  assert.equal(publicQuest(quest({ paidAt: 5 })).paid, true);
  assert.equal(rewardSummary({ ahn: 50 }), "50 Ahn");
});

test("the quest log lists active quests first, then rumored, done and failed, newest first", () => {
  const q = (status: Quest["status"], updatedAt: number) => ({ title: status + updatedAt, status, updatedAt });
  assert.deepEqual(
    sortQuests([["a", q("done", 9)], ["b", q("active", 1)], ["c", q("failed", 9)], ["d", q("rumored", 5)], ["e", q("active", 7)]]).map(([id]) => id),
    ["e", "b", "d", "a", "c"],
  );
  assert.equal(progressLabel(quest().objectives), "1 of 3");
  assert.equal(progressLabel([]), "");
});
