// Private messages (shared/messages.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { cleanAttachment, cleanText, directThread, isUnread, lastOf, threadMembers, threadName, unreadCount, type MessageThread } from "../shared/messages.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { playersCanMessageGm, type GameDoc, type TableState } from "../shared/types.ts";

const thread = (over: Partial<MessageThread> = {}): MessageThread => ({ members: ["gm", "ann"], createdBy: "gm", createdAt: 1, updatedAt: 1, ...over });

test("players can always message the GM (no longer a setting)", () => {
  assert.equal(playersCanMessageGm(undefined), true);
  assert.equal(playersCanMessageGm({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanMessageGm({ settings: { playersMessageGm: false } } as unknown as GameDoc), true);
  assert.equal(playersCanMessageGm({ settings: { playersMessageGm: true } } as unknown as GameDoc), true);
});

test("every thread has the GM; players never message each other", () => {
  const players = ["ann", "bo", "cy"];
  assert.deepEqual(threadMembers("gm", "gm", ["bo", "ann", "ann", "kicked"], players), ["gm", "ann", "bo"]);
  assert.deepEqual(threadMembers("gm", "gm", [], players), []);
  // A player's new thread is with the GM alone, whoever they pick.
  assert.deepEqual(threadMembers("gm", "ann", ["bo", "cy"], players), ["gm", "ann"]);
  assert.deepEqual(threadMembers("gm", "kicked", [], players), []);
  const threads = { t1: thread({ members: ["gm", "ann", "bo"], title: "Party" }), t2: thread() };
  assert.equal(directThread(threads, "gm", "ann"), "t2");
  assert.equal(directThread(threads, "gm", "bo"), undefined);
});

test("unread counts follow each person's last read", () => {
  const t = thread({ last: { by: "gm", text: "Psst", at: 50 }, readAt: { ann: 40 } });
  assert.equal(isUnread(t, "ann"), true);
  assert.equal(isUnread(t, "gm"), false, "your own message isn't unread");
  assert.equal(isUnread({ ...t, readAt: { ann: 50 } }, "ann"), false);
  assert.equal(unreadCount({ a: t, b: thread(), c: { ...t } }, "ann"), 2);
  assert.equal(threadName(t, "ann", { gm: "Ashton", ann: "Ann" }), "Ashton");
  assert.equal(threadName(thread({ title: "Party" }), "ann", {}), "Party");
});

test("messages are cleaned, and previews say what was attached", () => {
  assert.equal(cleanText("  hi  "), "hi");
  assert.equal(cleanText("x".repeat(3000)).length, 2000);
  assert.equal(cleanAttachment({ kind: "image", url: "javascript:alert(1)" }), undefined);
  assert.deepEqual(cleanAttachment({ kind: "entry", id: "abc", name: "  The ledger " }), { kind: "entry", id: "abc", name: "The ledger" });
  assert.deepEqual(lastOf({ by: "gm", text: "", at: 3, attachment: { kind: "image", url: "https://x/y.png" } }), { by: "gm", text: "📷 Image", at: 3 });
  assert.equal(lastOf({ by: "gm", text: "a\n\nb".padEnd(400, "z"), at: 3 })!.text.length, 120);
});

test("messages never reach the board or the shared log: the table can't hold them", () => {
  // The host saves only these table keys (firestore.rules), and none of them is messages.
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  const keys = /doc == "state" && isGm\(gameId\)\s*&& request\.resource\.data\.keys\(\)\.hasOnly\(\[([^\]]*)\]/.exec(rules)![1];
  assert.doesNotMatch(keys, /message/i);
  // And what the board and phones get from the table carries nothing about them.
  const table = { map: { name: "m", width: 2, height: 2 }, tokens: {}, log: ["Mira moves."] } as TableState;
  const players = tableForPlayers(table, { sound: true });
  assert.doesNotMatch(JSON.stringify(players), /message/i);
});
