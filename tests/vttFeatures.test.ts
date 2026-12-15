// Ideas from other virtual tabletops (design/vtt-research.md): map pings, rolling your own dice,
// the round summary, the call link and the rules quick look. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { cleanHandDice, faceOk, HAND_DICE_MAX, HandDice, handRollLine } from "../shared/handDice.ts";
import { cleanPing, GM_PING_COLOR, livePings, makePing, PING_GAP_MS, PING_MS, pingAllowed, pingSpot, PINGS_SHOWN, pingsOn, type Ping } from "../shared/pings.ts";
import { rowMatters, roundStart, stepRound, summarizeRound } from "../shared/roundSummary.ts";
import { callLinkOf, callSite, cleanCallLink, CALL_LINK_MAX } from "../shared/callLink.ts";
import { peekText } from "../shared/rulesRef.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";
import type { GameDoc, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "Gwen" };
const p1: Actor = { uid: "p1", role: "player", displayName: "Pat" };

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#4fb3bf",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

const table = (): TableState => ({
  map: { id: "m1", name: "m", width: 10, height: 8 },
  tokens: { roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }), rat: token("rat", "enemy", 3, 2, { justice: -100 }) },
  log: [],
});

// ---- Map pings ----

test("pings: a spot is clamped onto the map, and junk is refused", () => {
  assert.deepEqual(pingSpot(2.456, 3, { width: 10, height: 8 }), { x: 2.46, y: 3 });
  assert.deepEqual(pingSpot(-4, 99, { width: 10, height: 8 }), { x: 0, y: 8 });
  assert.equal(pingSpot("a", 1, { width: 10, height: 8 }), null);
  assert.equal(pingSpot(1, NaN, { width: 10, height: 8 }), null);
});

test("pings: a player's ping takes their character's colour and name; the GM's is gold", () => {
  const t = table();
  const mine = makePing(t, p1, 4.5, 1.5, 1000, "a")!;
  assert.deepEqual({ name: mine.name, color: mine.color, x: mine.x, y: mine.y, mapId: mine.mapId, at: mine.at }, { name: "roland", color: "#4fb3bf", x: 4.5, y: 1.5, mapId: "m1", at: 1000 });
  const gms = makePing(t, gm, 1, 1, 1000, "b")!;
  assert.equal(gms.color, GM_PING_COLOR);
  assert.equal(gms.name, "Gwen");
  // Someone with no character on the map pings in gold with their own name.
  assert.equal(makePing(t, { uid: "p2", role: "player", displayName: "Sam" }, 1, 1, 1000, "c")!.name, "Sam");
  assert.equal(makePing(undefined, p1, 1, 1, 1000, "d"), null);
});

test("pings: quick repeats are dropped, and each shows for a few seconds, newest few only", () => {
  assert.equal(pingAllowed(undefined, 5), true);
  assert.equal(pingAllowed(1000, 1000 + PING_GAP_MS - 1), false);
  assert.equal(pingAllowed(1000, 1000 + PING_GAP_MS), true);
  const p = (id: string, at: number): Ping => ({ id, uid: "u", name: "n", color: "#fff", x: 1, y: 1, mapId: "m1", at });
  assert.deepEqual(livePings([p("old", 0), p("new", 2000)], PING_MS + 1).map((x) => x.id), ["new"]);
  const many = Array.from({ length: PINGS_SHOWN + 3 }, (_, i) => p(String(i), 100));
  assert.equal(livePings(many, 200).length, PINGS_SHOWN);
  assert.equal(livePings(many, 200)[0].id, "3");
  assert.deepEqual(pingsOn([p("a", 0), { ...p("b", 0), mapId: "m2" }], "m2").map((x) => x.id), ["b"]);
});

test("pings from the host are checked before they're drawn", () => {
  assert.equal(cleanPing(null), null);
  assert.equal(cleanPing({ id: 3, x: 1, y: 1, at: 1 }), null);
  const ok = cleanPing({ id: "a", uid: "u", name: "<b>x</b>", color: "red;background:url(x)", x: 1, y: 2, mapId: "m1", at: 5 })!;
  assert.equal(ok.color, GM_PING_COLOR);
  assert.equal(ok.name, "<b>x</b>"); // React prints it as text.
});

// ---- Roll your own dice ----

test("hand dice: only whole faces on a die's sides are kept", () => {
  assert.deepEqual(cleanHandDice("junk"), []);
  assert.deepEqual(
    cleanHandDice([
      { purpose: "story", sides: 20, face: 17 },
      { purpose: "die", sides: 6, face: 7 },
      { purpose: "die", sides: 6, face: 0 },
      { purpose: "die", sides: 6, face: 4, key: "d1" },
      { purpose: "speed", sides: 6, face: 4 },
      { purpose: "die", sides: 500, face: 4 },
    ]),
    [
      { purpose: "story", sides: 20, face: 17 },
      { purpose: "die", sides: 6, face: 4, key: "d1" },
    ],
  );
  assert.equal(cleanHandDice(Array.from({ length: 50 }, () => ({ purpose: "die", sides: 4, face: 2 }))).length, HAND_DICE_MAX);
  assert.equal(faceOk(3, 6), true);
  assert.equal(faceOk(7, 6), false);
  assert.equal(faceOk(undefined, 6), false);
  assert.equal(faceOk(2.5, 6), false);
});

test("hand dice: a Page die finds its own face by id, a Story Roll takes the d20, Speed rolls as usual", () => {
  const h = new HandDice();
  h.add("roland", [
    { purpose: "die", sides: 6, face: 2, key: "a" },
    { purpose: "die", sides: 8, face: 7, key: "b" },
    { purpose: "story", sides: 20, face: 19 },
  ]);
  assert.equal(h.take("roland", "die", 8, "b"), 7);
  assert.equal(h.take("roland", "die", 8, "b"), undefined, "used once");
  assert.equal(h.take("roland", "speed", 6), undefined);
  assert.equal(h.take("rat", "die", 6, "a"), undefined, "only that character's");
  // A die that grew (d6 → d7) still uses the face; one that shrank is held to its new Max.
  assert.equal(h.take("roland", "die", 4, "a"), 2);
  assert.equal(h.take("roland", "story", 20), 19);
  assert.equal(h.count("roland"), 0);
  h.add("roland", [{ purpose: "die", sides: 6, face: 6, key: "x" }, { purpose: "story", sides: 20, face: 1 }]);
  h.clear("roland", "story");
  // Page dice wait while their Page is slotted; after a grace period, others are dropped.
  h.keepOnly("roland", new Set(["x"]), Date.now());
  assert.equal(h.count("roland"), 1);
  h.add("roland", [{ purpose: "die", sides: 6, face: 2, key: "gone" }], 0);
  h.keepOnly("roland", new Set(["x"]), 1);
  assert.equal(h.count("roland"), 2, "still in its grace period");
  h.keepOnly("roland", new Set(["x"]), 60_000);
  assert.equal(h.count("roland"), 1);
  h.clear();
  assert.equal(h.count("roland"), 0);
  assert.equal(handRollLine("Roland", [6, 3]), "  Roland rolled by hand: 6, 3.");
});

test("hand dice: the engine uses a player's Story Roll face", () => {
  const t = table();
  const h = new HandDice();
  h.add("roland", [{ purpose: "story", sides: 20, face: 17 }]);
  const ctx: EngineContext = { loadout: () => undefined, roll: (sides, owner, purpose, key) => h.take(owner, purpose, sides, key) };
  applyAction(t, { type: "storyRoll", tokenId: "roland", stat: "justice" }, p1, ctx);
  assert.match(t.log.join("\n"), /Story Roll: 17/);
  assert.equal(t.storyRoll?.roll, 17);
});

test("hand dice: a Page's die resolves with the face rolled for it, by its id", () => {
  const run = (face: number) => {
    const t = table();
    const d: Dice = { id: "die-1", kind: "slash", counter: false, sides: 6, basePower: 0 };
    const pg: Page = { id: "cut", name: "Cut", kind: "basic", cost: 0, type: "melee", dice: [d], effect: "" };
    const loadout: Loadout = { pages: { cut: pg }, deck: Array(12).fill("cut"), aux: [] };
    const h = new HandDice();
    const keys: (string | undefined)[] = [];
    const ctx: EngineContext = {
      loadout: (id) => (id === "roland" ? loadout : undefined),
      roll: (sides, owner, purpose, key) => {
        if (purpose === "die") keys.push(key);
        return h.take(owner, purpose, sides, key);
      },
    };
    applyAction(t, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
    const card = t.combat!.decks.roland.hand.find((c) => c.pageId === "cut")!;
    applyAction(t, { type: "aim", source: "hand", cardId: card.id }, p1, ctx);
    h.add("roland", [{ purpose: "die", sides: 6, face, key: "die-1" }]);
    applyAction(t, { type: "slot", targets: ["rat"] }, p1, ctx);
    applyAction(t, { type: "endTurn" }, p1, ctx);
    applyAction(t, { type: "endTurn" }, gm, ctx); // Roland's turn again: the Page hits One-Sided.
    assert.ok(keys.includes("die-1"), "the engine names the die it rolls");
    return t.tokens.rat.resources.hp;
  };
  assert.equal(run(1) - run(6), 5);
});

// ---- Round summary ----

test("round summary: what each character lost, who's Staggered or close to it, once the round moves on", () => {
  const t = table();
  t.combat = { round: 1, order: [{ tokenId: "roland", roll: 1, bonus: 0, speed: 1, dice: 1 }, { tokenId: "rat", roll: 1, bonus: 0, speed: 1, dice: 1 }], turn: 0, phase: "actions", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {} } as unknown as TableState["combat"];
  const first = stepRound(undefined, t);
  assert.equal(first.ended, undefined, "the first look takes a picture, no summary");
  // During the round: Roland heals 2 after taking 10; the rat loses 16 Stagger.
  t.tokens.roland.resources.hp = 22;
  t.tokens.rat.resources.stagger = 4;
  t.combat!.tally = { roland: { won: 1, dealt: 9, best: 5 } };
  assert.equal(stepRound(first.start, t).ended, undefined, "same round: nothing yet");
  t.combat!.round = 2;
  const { ended, start } = stepRound(first.start, t);
  assert.equal(start?.round, 2);
  assert.equal(ended?.round, 1);
  const [roland, rat] = ended!.rows;
  assert.equal(roland.tokenId, "roland", "players first");
  assert.equal(roland.hpLost, 8);
  assert.equal(roland.dealt, 9);
  assert.equal(rat.staggerLost, 16);
  assert.equal(rat.nearStagger, true);
  assert.equal(rowMatters(rat), true);
});

test("round summary: Staggered mid-round still says Staggered after recovering, never Close to Stagger", () => {
  const t = table();
  t.combat = { round: 1, order: [{ tokenId: "roland", roll: 1, bonus: 0, speed: 1, dice: 1 }, { tokenId: "rat", roll: 1, bonus: 0, speed: 1, dice: 1 }], turn: 0, phase: "actions", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {} } as unknown as TableState["combat"];
  let start = stepRound(undefined, t).start;
  // The rat is Staggered during the round...
  t.tokens.rat.resources.stagger = 0;
  t.tokens.rat.status = { staggered: true, staggerUpkeeps: 0 };
  start = stepRound(start, t).start;
  // ...recovers (full Stagger Resist), then is hit low again before the round ends.
  t.tokens.rat.status = { staggered: false, staggerUpkeeps: 0 };
  t.tokens.rat.resources.stagger = 2;
  start = stepRound(start, t).start;
  t.combat!.round = 2;
  const step = stepRound(start, t);
  const rat = step.ended!.rows.find((r) => r.tokenId === "rat")!;
  assert.equal(rat.staggered, true);
  assert.equal(rat.nearStagger, false);
  // The next round starts with a clean slate: the rat isn't Staggered now.
  assert.equal(step.start?.staggered, undefined);
});

test("round summary: no Stagger Resist left counts as Staggered, not Close to Stagger", () => {
  const t = table();
  t.combat = { round: 1, order: [{ tokenId: "rat", roll: 1, bonus: 0, speed: 1, dice: 1 }], turn: 0, phase: "actions", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {} } as unknown as TableState["combat"];
  const start = roundStart(t)!;
  t.tokens.rat.resources.stagger = 0;
  t.combat!.round = 2;
  const [rat] = summarizeRound(start, t)!.rows;
  assert.equal(rat.staggered, true);
  assert.equal(rat.nearStagger, false);
});

test("round summary: secret Health stays secret, a jump in rounds or a new combat starts over", () => {
  const t = table();
  t.combat = { round: 3, order: [{ tokenId: "rat", roll: 1, bonus: 0, speed: 1, dice: 1 }], turn: 0, phase: "actions", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {} } as unknown as TableState["combat"];
  t.tokens.rat.concealed = true;
  t.tokens.rat.secret = { hp: true };
  const start = roundStart(t)!;
  t.tokens.rat.resources.hp = 1;
  t.combat!.round = 4;
  const s = summarizeRound(start, t)!;
  assert.equal(s.rows[0].hpLost, 0);
  assert.equal(s.rows[0].secret, true);
  assert.equal(s.rows[0].dealt, undefined, "no tally on players' screens");
  t.combat!.round = 7;
  assert.equal(stepRound(start, t).ended, undefined);
  assert.deepEqual(stepRound(start, { ...t, combat: undefined }), { start: undefined });
});

// ---- Call link ----

test("call link: a web address is kept (https), anything else refused, empty clears it", () => {
  assert.equal(cleanCallLink(""), "");
  assert.equal(cleanCallLink("   "), "");
  assert.equal(cleanCallLink("https://discord.gg/abc"), "https://discord.gg/abc");
  assert.equal(cleanCallLink("meet.jit.si/our-table"), "https://meet.jit.si/our-table");
  assert.equal(cleanCallLink("http://example.com/call"), "https://example.com/call");
  assert.equal(cleanCallLink("javascript:alert(1)"), null);
  assert.equal(cleanCallLink("ftp://example.com"), null);
  assert.equal(cleanCallLink("https://user:pw@example.com"), null);
  assert.equal(cleanCallLink("localhost"), null);
  assert.equal(cleanCallLink("https://x.com/" + "a".repeat(CALL_LINK_MAX)), null);
  const game = (callLink?: string) => ({ settings: callLink === undefined ? {} : { callLink } }) as Pick<GameDoc, "settings">;
  assert.equal(callLinkOf(game()), undefined, "games saved before have no button");
  assert.equal(callLinkOf(game("javascript:alert(1)")), undefined);
  assert.equal(callLinkOf(game("https://discord.gg/abc")), "https://discord.gg/abc");
  assert.equal(callSite("https://www.example.com/x"), "example.com");
});

// ---- Rules quick look, preferences ----

test("the quick look shows the start of a rule, cut at a word", () => {
  assert.equal(peekText("Short  rule\ntext."), "Short rule text.");
  const long = "word ".repeat(100);
  const peek = peekText(long, 50);
  assert.ok(peek.length <= 51 && peek.endsWith("…"));
  assert.ok(!peek.includes("wor…"), "never mid-word");
});

test("roll your own dice is off and the round summary on until someone changes them", () => {
  assert.equal(DEFAULT_PREFS.ownDice, false);
  assert.equal(DEFAULT_PREFS.roundSummary, true);
  assert.equal(prefsOf({ ownDice: true }).ownDice, true);
  assert.equal(prefsOf({ ownDice: "yes", roundSummary: 0 }).roundSummary, true);
});
