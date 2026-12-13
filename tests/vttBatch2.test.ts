// The second batch of ideas from other virtual tabletops (design/vtt-research.md): the foreground
// (roof) layer, token lock, quick emotes, the session chat, session zero and character files.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character } from "../shared/character.ts";
import { applyAction, type Actor } from "../shared/engine.ts";
import { aboveItems, belowItems, covers } from "../shared/foreground.ts";
import { cleanItem } from "../shared/maps.ts";
import { CHAT_KEPT, CHAT_MAX, cleanChatText, clearChat, sayInChat, unreadChat } from "../shared/chat.ts";
import { cleanEmote, EMOTE_GAP_MS, EMOTE_MS, EMOTES_SHOWN, emoteAllowed, liveEmotes, makeEmote, type Emote } from "../shared/emotes.ts";
import { answeredCount, cleanAnswers, cleanSessionZero, QUESTIONS_MAX, sessionZeroOf, SUGGESTED_QUESTIONS } from "../shared/sessionZero.ts";
import { characterFileName, characterInFile, characterPackage, planCharacterImport } from "../shared/characterFile.ts";
import { packZip, unpackZip } from "../shared/packageZip.ts";
import { blankCharacter } from "../shared/ruleset.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";
import type { GameDoc, MapItem, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "Gwen" };
const p1: Actor = { uid: "p1", role: "player", displayName: "Pat" };
const p2: Actor = { uid: "p2", role: "player", displayName: "Sam" };

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#4fb3bf",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

const table = (): TableState => ({
  map: { id: "m1", name: "m", width: 10, height: 8 },
  tokens: { roland: token("roland", "player", 2, 2, { ownerId: "p1", name: "Roland" }), rat: token("rat", "enemy", 3, 2) },
  log: [],
});

// ---- Foreground layer ----

test("roofs: images marked Above tokens go over them; the rest stay under", () => {
  const roof: MapItem = { id: "r", kind: "image", x: 1, y: 1, w: 3, h: 2, url: "https://x/roof.png", above: true };
  const rug: MapItem = { id: "g", kind: "image", x: 0, y: 0, w: 1, h: 1, url: "https://x/rug.png" };
  const pin: MapItem = { id: "p", kind: "pin", x: 2, y: 2 };
  const map = { items: [roof, rug, pin] };
  assert.deepEqual(aboveItems(map).map((i) => i.id), ["r"]);
  assert.deepEqual(belowItems(map).map((i) => i.id), ["g"]);
});

test("roofs: see-through while a token's tile is under one", () => {
  const roof = { x: 1, y: 1, w: 3, h: 2 };
  assert.equal(covers(roof, [{ x: 2, y: 2 }]), true);
  assert.equal(covers(roof, [{ x: 1, y: 1 }]), true);
  assert.equal(covers(roof, [{ x: 4, y: 1 }]), false, "the tile just past the edge");
  assert.equal(covers(roof, [{ x: 0, y: 0 }, { x: 9, y: 9 }]), false);
  assert.equal(covers({ x: 1.5, y: 1, w: 0.5, h: 1 }, [{ x: 1, y: 1 }]), false, "a sliver that misses the tile's middle");
});

test("roofs: the editor keeps Above tokens on images only, and old maps have none", () => {
  assert.equal(cleanItem({ kind: "image", url: "https://x/roof.png", above: true } as Partial<MapItem>).above, true);
  assert.equal(cleanItem({ kind: "pin", above: true } as Partial<MapItem>).above, undefined);
  assert.equal(cleanItem({ kind: "image", url: "https://x/roof.png", above: "yes" } as unknown as Partial<MapItem>).above, undefined);
  assert.equal(cleanItem({ kind: "image", url: "https://x/rug.png" }).above, undefined);
});

// ---- Token lock ----

test("token lock: only the GM locks; a locked token doesn't move for anyone until unlocked", () => {
  const t = table();
  assert.throws(() => applyAction(t, { type: "lockToken", tokenId: "roland", locked: true }, p1), /GM only/);
  assert.equal(applyAction(t, { type: "lockToken", tokenId: "roland", locked: true }, gm), true);
  assert.equal(t.tokens.roland.locked, true);
  assert.equal(applyAction(t, { type: "lockToken", tokenId: "roland", locked: true }, gm), false, "already locked");
  assert.throws(() => applyAction(t, { type: "move", tokenId: "roland", x: 5, y: 5 }, p1), /The GM locked Roland in place/);
  assert.throws(() => applyAction(t, { type: "move", tokenId: "roland", x: 5, y: 5 }, gm), /Unlock it to move it/);
  assert.throws(() => applyAction(t, { type: "step", tokenId: "roland", dx: 1, dy: 0 }, gm), /locked in place/);
  assert.deepEqual([t.tokens.roland.x, t.tokens.roland.y], [2, 2]);
  // Moving onto its own tile is no move at all, so it's not refused.
  assert.equal(applyAction(t, { type: "move", tokenId: "roland", x: 2, y: 2 }, gm), false);
  applyAction(t, { type: "lockToken", tokenId: "roland", locked: false }, gm);
  assert.equal(t.tokens.roland.locked, undefined);
  assert.equal(applyAction(t, { type: "move", tokenId: "roland", x: 5, y: 5 }, p1), true);
});

test("token lock: a locked character can't walk on their turn in combat", () => {
  const t = table();
  t.combat = { round: 1, order: [{ tokenId: "roland", roll: 6, bonus: 0, speed: 6, dice: 1 }, { tokenId: "rat", roll: 1, bonus: 0, speed: 1, dice: 1 }], turn: 0, phase: "actions", movementLeft: 5, pages: {}, decks: {}, slots: [], counters: {} } as unknown as TableState["combat"];
  applyAction(t, { type: "lockToken", tokenId: "roland", locked: true }, gm);
  assert.throws(() => applyAction(t, { type: "turnMove", x: 3, y: 3 }, p1), /locked/);
  assert.equal(t.combat!.movementLeft, 5, "no Movement spent");
  applyAction(t, { type: "lockToken", tokenId: "roland", locked: false }, gm);
  assert.equal(applyAction(t, { type: "turnMove", x: 2, y: 3 }, p1), true);
});

// ---- Emotes ----

test("emotes: players float them over their own characters, the GM over anyone", () => {
  const t = table();
  assert.deepEqual(makeEmote(t, p1, "roland", "cheer", 5, "e1"), { id: "e1", tokenId: "roland", emote: "cheer", at: 5 });
  assert.equal(makeEmote(t, p1, "rat", "cheer", 5, "e1"), null, "not someone else's token");
  assert.equal(makeEmote(t, p2, "roland", "cheer", 5, "e1"), null);
  assert.ok(makeEmote(t, gm, "rat", "angry", 5, "e1"));
  assert.equal(makeEmote(t, gm, "rat", "dance", 5, "e1"), null, "only the set emotes");
  assert.equal(makeEmote(t, gm, "nobody", "cheer", 5, "e1"), null);
  assert.equal(makeEmote(undefined, gm, "rat", "cheer", 5, "e1"), null);
});

test("emotes: spaced out per person, cleaned on arrival, and gone after a moment", () => {
  assert.equal(emoteAllowed(undefined, 0), true);
  assert.equal(emoteAllowed(1000, 1000 + EMOTE_GAP_MS - 1), false);
  assert.equal(emoteAllowed(1000, 1000 + EMOTE_GAP_MS), true);
  assert.deepEqual(cleanEmote({ id: "e", tokenId: "roland", emote: "wow", at: 3 }), { id: "e", tokenId: "roland", emote: "wow", at: 3 });
  assert.equal(cleanEmote({ id: "e", tokenId: "roland", emote: "<img>", at: 3 }), null);
  assert.equal(cleanEmote({ id: "e", tokenId: 4, emote: "wow", at: 3 }), null);
  const list: Emote[] = Array.from({ length: EMOTES_SHOWN + 3 }, (_, i) => ({ id: `e${i}`, tokenId: "roland", emote: "yes", at: 1000 + i }));
  assert.equal(liveEmotes(list, 1100).length, EMOTES_SHOWN);
  assert.equal(liveEmotes(list, 1100).at(-1)!.id, `e${EMOTES_SHOWN + 2}`, "the newest stay");
  assert.equal(liveEmotes(list, 1000 + EMOTE_MS + EMOTES_SHOWN + 5).length, 0);
});

test("emotes: everyone sees them unless they turn them off", () => {
  assert.equal(DEFAULT_PREFS.showEmotes, true);
  assert.equal(prefsOf({ showEmotes: false }).showEmotes, false);
  assert.equal(prefsOf({ showEmotes: "no" }).showEmotes, true);
});

// ---- Session chat ----

test("chat: a player speaks as their character, the GM as themselves", () => {
  const t = table();
  assert.equal(applyAction(t, { type: "chat", text: "  Watch   the rat!  " }, p1), true);
  assert.equal(applyAction(t, { type: "chat", text: "It bites." }, gm), true);
  const [a, b] = t.chat!;
  assert.deepEqual([a.name, a.text, a.by, a.gm, a.color], ["Roland", "Watch the rat!", "p1", undefined, "#4fb3bf"]);
  assert.deepEqual([b.name, b.gm], ["Gwen", true]);
  // A player without a character on the map uses their account name.
  applyAction(t, { type: "chat", text: "hi" }, p2);
  assert.equal(t.chat!.at(-1)!.name, "Sam");
  assert.equal(t.log.length, 0, "chat stays out of the log");
});

test("chat: empty lines are refused, long ones cut, and only the newest are kept", () => {
  const t = table();
  assert.throws(() => applyAction(t, { type: "chat", text: "   " }, p1), /Write something/);
  assert.equal(cleanChatText("x".repeat(CHAT_MAX + 50)).length, CHAT_MAX);
  assert.equal(cleanChatText("a\n\n\n\nb\u0007"), "a\n\nb");
  for (let i = 0; i < CHAT_KEPT + 5; i++) sayInChat(t, p1, `line ${i}`, i, `c${i}`);
  assert.equal(t.chat!.length, CHAT_KEPT);
  assert.equal(t.chat![0].text, "line 5");
});

test("chat: only the GM clears it; unread counts others' lines since the last one seen", () => {
  const t = table();
  sayInChat(t, p1, "one", 1, "c1");
  sayInChat(t, gm, "two", 2, "c2");
  sayInChat(t, p2, "three", 3, "c3");
  assert.equal(unreadChat(t.chat, undefined, "p1"), 2, "your own lines aren't news");
  assert.equal(unreadChat(t.chat, "c2", "p1"), 1);
  assert.equal(unreadChat(t.chat, "c3", "p1"), 0);
  assert.equal(unreadChat(t.chat, "gone", "p1"), 2, "a line that dropped off counts everything");
  assert.throws(() => applyAction(t, { type: "clearChat" }, p1), /GM only/);
  assert.equal(applyAction(t, { type: "clearChat" }, gm), true);
  assert.equal(t.chat, undefined);
  assert.equal(clearChat(t), false);
});

// ---- Session zero ----

test("session zero: the GM's questions are tidied; none means it isn't asked", () => {
  const z = cleanSessionZero({ intro: "  Hi  ", questions: [{ id: "q1", text: "  Tone? " }, { id: "q1", text: "Lines?" }, { id: "bad id!", text: "Veils?" }, { text: "   " }] })!;
  assert.equal(z.intro, "Hi");
  assert.deepEqual(z.questions.map((q) => q.text), ["Tone?", "Lines?", "Veils?"]);
  assert.equal(new Set(z.questions.map((q) => q.id)).size, 3, "ids stay unique");
  assert.equal(z.questions[0].id, "q1");
  assert.equal(cleanSessionZero({ questions: [{ text: " " }] }), undefined);
  assert.equal(cleanSessionZero(null), undefined);
  const many = cleanSessionZero({ questions: Array.from({ length: QUESTIONS_MAX + 4 }, (_, i) => ({ text: `Q${i}` })) })!;
  assert.equal(many.questions.length, QUESTIONS_MAX);
  assert.ok(SUGGESTED_QUESTIONS.length >= 4);
  assert.equal(sessionZeroOf({ settings: {} } as GameDoc), undefined, "games made before it ask nothing");
  assert.equal(sessionZeroOf({ settings: { sessionZero: z } } as GameDoc)!.questions.length, 3);
});

test("session zero: a player's answers keep only the game's questions", () => {
  const qs = [{ id: "a", text: "Tone?" }, { id: "b", text: "Lines?" }];
  const saved = cleanAnswers(qs, { a: "  grim ", b: "   ", c: "sneaky extra" }, 9);
  assert.deepEqual(saved, { answers: { a: "grim" }, updatedAt: 9 });
  assert.equal(answeredCount(qs, saved), 1);
  assert.equal(answeredCount(qs, undefined), 0);
});

// ---- Character files ----

const sheet = (): Character => {
  const c = blankCharacter("p1", "Mira");
  c.rank = 7;
  c.primary.justice = 3;
  c.inventory.items.push({ id: "inv1", templateId: "potion", name: "Potion", description: "", kind: "item" } as never);
  c.portrait = "https://example.com/mira.png";
  c.pendingEdits = { stats: { primary: { fortitude: 9, prudence: 0, justice: 0, temperance: 0 } } };
  return c;
};
const library = { items: { potion: { name: "Potion", description: "Heals", kind: "item" } as never, other: { name: "Rope", description: "", kind: "item" } as never }, effects: {} };

test("character files: the sheet goes with what it uses, without changes waiting for the GM", () => {
  const pkg = characterPackage(sheet(), "p1", library, { gameName: "Old game", now: 5 });
  assert.equal(pkg.name, "Mira");
  assert.equal(pkg.game, "Old game");
  const c = characterInFile(pkg);
  assert.equal(c.rank, 7);
  assert.equal(c.pendingEdits, undefined);
  assert.deepEqual(Object.keys(pkg.contents.items ?? {}), ["potion"], "only the item it uses");
  // Through the zip and back.
  const back = unpackZip(packZip(pkg, new Map()));
  assert.equal(characterInFile(back.pkg).name, "Mira");
  assert.equal(characterFileName("  Mira / the Bold! "), "Mira-the-Bold.solp");
  assert.equal(characterFileName("///"), "character.solp");
});

test("character files: a file must hold exactly one player character", () => {
  const pkg = characterPackage(sheet(), "p1", library, { now: 5 });
  assert.throws(() => characterInFile({ ...pkg, contents: {} }), /no character/);
  assert.throws(() => characterInFile({ ...pkg, contents: { npcs: { a: {} as never } } }), /GM characters/);
  assert.throws(() => characterInFile({ ...pkg, contents: { characters: { a: sheet(), b: sheet() } } }), /more than one/);
});

test("character files: a player's load keeps their Rank and waits for the GM on approved parts", () => {
  const pkg = characterPackage(sheet(), "p1", library, { now: 5 });
  const game = { settings: { playerEdit: { stats: false } } } as unknown as GameDoc;
  const saved = blankCharacter("p9", "Old");
  saved.rank = 9;
  const plan = planCharacterImport(pkg, { items: {}, effects: {} }, game, { uid: "p9", isGm: false, saved, newId: () => "new1", now: 50 });
  assert.equal(plan.sheet.ownerId, "p9");
  assert.equal(plan.sheet.rank, 9, "the GM sets Rank");
  assert.equal(plan.sheet.name, "Mira");
  assert.equal(plan.sheet.primary.justice, 0, "stats wait for the GM");
  assert.equal(plan.sheet.pendingEdits?.stats?.primary?.justice, 3);
  assert.deepEqual(plan.waiting, ["stats"]);
  // The item it uses comes along as the player's own, waiting for approval.
  assert.equal(plan.writes.length, 1);
  assert.equal(plan.writes[0].kind, "items");
  assert.equal(plan.writes[0].doc.createdBy, "p9");
  assert.equal(plan.writes[0].doc.pending, true);
  assert.equal(plan.sheet.inventory.items[0].templateId, "new1", "pointing at the new copy");
});

test("character files: the game's own item by that name is used; the GM's load comes in as it is", () => {
  const pkg = characterPackage(sheet(), "p1", library, { now: 5 });
  const theirs = { items: { mine1: { name: "Potion", description: "Theirs", kind: "item" } as never }, effects: {} };
  const plan = planCharacterImport(pkg, theirs, { settings: {} } as GameDoc, { uid: "p9", isGm: true, newId: () => "new1", now: 50 });
  assert.equal(plan.writes.length, 0);
  assert.equal(plan.sheet.inventory.items[0].templateId, "mine1");
  assert.equal(plan.sheet.rank, 7, "the GM brings the Rank too");
  assert.equal(plan.sheet.primary.justice, 3);
  assert.equal(plan.sheet.pendingEdits, undefined);
  assert.deepEqual(plan.waiting, []);
  // A game that lets players make items doesn't hold theirs back.
  const open = planCharacterImport(pkg, { items: {}, effects: {} }, { settings: { playersCreateItems: true } } as GameDoc, { uid: "p9", isGm: false, newId: () => "n", now: 1 });
  assert.equal(open.writes[0].doc.pending, undefined);
});
