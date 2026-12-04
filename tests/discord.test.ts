// Posting to Discord (shared/discord.ts): the Game setting, webhook links, the combat summary and
// the messages. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { tallyFx } from "../shared/combat.ts";
import { cleanDiscordPost, cleanWebhookUrl, combatMvp, combatSummary, DISCORD_EVENTS, discordConnected, discordEventPatch, discordEventsOn, discordMessage, discordOn } from "../shared/discord.ts";
import { newGameSettings } from "../shared/gameSettings.ts";
import type { CombatState, GameDoc, TableState, Token } from "../shared/types.ts";

const game = (settings: GameDoc["settings"]): GameDoc => ({ name: "The Hollow Court", gmId: "gm", memberIds: ["gm"], members: {}, createdAt: 1, settings });

test("off by default: a saved game, a new game, and a connected game with no events post nothing", () => {
  for (const g of [undefined, game(undefined), game({}), game(newGameSettings())]) {
    assert.equal(discordConnected(g), false);
    for (const e of DISCORD_EVENTS) assert.equal(discordOn(g, e.key), false);
  }
  const connected = game({ discord: { connectedAt: 5, webhook: "Log" } });
  assert.equal(discordConnected(connected), true);
  assert.deepEqual(discordEventsOn(connected), []);
});

test("an event posts only while a webhook is connected and the GM turned it on", () => {
  assert.equal(discordOn(game({ discord: { events: { combat: true } } }), "combat"), false);
  const g = game({ discord: { connectedAt: 5, events: { combat: true, recap: false } } });
  assert.equal(discordOn(g, "combat"), true);
  assert.equal(discordOn(g, "recap"), false);
  assert.deepEqual(discordEventsOn(g), ["combat"]);
  assert.deepEqual(discordEventPatch("quests", true), { "settings.discord.events.quests": true });
});

test("the five events Ashton picked, and no per-roll posts", () => {
  assert.deepEqual(DISCORD_EVENTS.map((e) => e.key), ["start", "poll", "recap", "combat", "quests"]);
});

test("only Discord's own webhook links are accepted, cleaned to one form", () => {
  const id = "123456789012345678";
  const token = "AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789-abc";
  const clean = `https://discord.com/api/webhooks/${id}/${token}`;
  assert.equal(cleanWebhookUrl(clean), clean);
  assert.equal(cleanWebhookUrl(` https://discordapp.com/api/webhooks/${id}/${token}?wait=true `), clean);
  assert.equal(cleanWebhookUrl(`https://ptb.discord.com/api/v10/webhooks/${id}/${token}/`), clean);
  for (const bad of [
    `http://discord.com/api/webhooks/${id}/${token}`,
    `https://discord.com.evil.example/api/webhooks/${id}/${token}`,
    `https://evil.example/?https://discord.com/api/webhooks/${id}/${token}`,
    `https://discord.com/api/webhooks/${id}`,
    `https://discord.com/api/webhooks/abc/${token}`,
    "",
    42,
    undefined,
  ]) {
    assert.equal(cleanWebhookUrl(bad), undefined, String(bad));
  }
});

const tok = (id: string, side: Token["side"], extra: Partial<Token> = {}): Token => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  side,
  x: 0,
  y: 0,
  color: "#fff",
  resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
  ...extra,
});

function fight(): TableState {
  const combat = { round: 3, order: ["ayla", "bo", "knight", "lurker"].map((tokenId) => ({ tokenId })), turn: 0, phase: "actions", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {} } as unknown as CombatState;
  return {
    map: { name: "m", width: 4, height: 4 },
    tokens: {
      ayla: tok("ayla", "player", { ownerId: "p1" }),
      bo: tok("bo", "player", { ownerId: "p2" }),
      knight: tok("knight", "enemy", { resources: { ...tok("x", "enemy").resources, hp: 0 } }),
      lurker: tok("lurker", "enemy", { hidden: true }),
    },
    log: [],
    combat,
  };
}

test("the tally counts Clashes won, damage dealt each way and the best die", () => {
  const t = fight();
  const c = t.combat!;
  const hp = (a: number, b: number) => ({ ayla: { resources: { ...t.tokens.ayla.resources, hp: a } }, knight: { resources: { ...t.tokens.knight.resources, hp: b } } });
  const die = (power: number) => ({ kind: "slash" as const, sides: 6, basePower: 0, power });
  tallyFx(c, {
    a: "ayla",
    b: "knight",
    before: hp(30, 30),
    rounds: [
      { a: die(5), b: die(2), result: "a", after: hp(30, 25) },
      { a: die(1), b: die(6), result: "b", after: hp(24, 25) },
      { a: die(4), result: "hit", after: hp(24, 21) },
    ],
  });
  assert.deepEqual(c.tally?.ayla, { won: 1, dealt: 9, best: 5 });
  assert.deepEqual(c.tally?.knight, { won: 1, dealt: 6, best: 6 });
});

test("the combat summary: party first, hidden foes as ???, who fell, the MVP, and quiet players left out", () => {
  const t = fight();
  t.combat!.tally = { ayla: { won: 2, dealt: 12, best: 7 }, bo: { won: 3, dealt: 20, best: 9 }, knight: { won: 1, dealt: 6, best: 6 } };
  const all = combatSummary(t, () => false)!;
  assert.equal(all.rounds, 3);
  assert.deepEqual(all.lines.map((l) => [l.name, l.side, l.fell]), [
    ["Ayla", "party", false],
    ["Bo", "party", false],
    ["Knight", "foe", true],
    ["???", "foe", false],
  ]);
  assert.equal(combatMvp(all)?.name, "Bo");
  // Bo's player keeps their character out of Discord: not named anywhere, only counted.
  const quiet = combatSummary(t, (uid) => uid === "p2")!;
  assert.equal(quiet.quiet, 1);
  assert.ok(!quiet.lines.some((l) => l.name === "Bo"));
  assert.equal(combatMvp(quiet)?.name, "Ayla");
  const msg = JSON.stringify(discordMessage({ event: "combat", summary: quiet }, "The Hollow Court"));
  assert.ok(!msg.includes("Bo"));
  assert.ok(msg.includes("…and 1 more"));
  assert.ok(msg.includes("MVP: **Ayla**"));
  assert.equal(combatSummary({ ...t, combat: undefined }, () => false), undefined);
});

test("what a browser sends is cleaned: unknown events refused, text cut to Discord's limits", () => {
  assert.equal(cleanDiscordPost({ event: "roll", total: 20 }), undefined);
  assert.equal(cleanDiscordPost(null), undefined);
  assert.equal(cleanDiscordPost({ event: "poll", title: "x", times: [] }), undefined);
  assert.equal(cleanDiscordPost({ event: "quests", kind: "clue", quest: " " }), undefined);
  const recap = cleanDiscordPost({ event: "recap", title: "x".repeat(500), body: "y".repeat(9000), extra: "z" });
  assert.ok(recap && recap.event === "recap" && recap.title.length === 120 && recap.body.length === 3800 && !("extra" in recap));
  const combat = cleanDiscordPost({ event: "combat", summary: { rounds: -2, quiet: 1, lines: Array(40).fill({ name: "A", side: "party", won: 1e9, dealt: "7", best: 3, fell: "yes" }) } });
  assert.ok(combat && combat.event === "combat");
  assert.equal(combat.summary.rounds, 0);
  assert.equal(combat.summary.lines.length, 20);
  assert.deepEqual(combat.summary.lines[0], { name: "A", side: "party", won: 99_999, dealt: 7, best: 3, fell: false });
  const clue = cleanDiscordPost({ event: "quests", kind: "clue", quest: "The ledger", text: "It was forged", image: "javascript:alert(1)" });
  assert.deepEqual(clue, { event: "quests", kind: "clue", quest: "The ledger", text: "It was forged" });
});

test("messages never ping anyone from game text; only Game starting may mention @here, when the GM turned it on", () => {
  const sneaky = discordMessage({ event: "recap", title: "@everyone look", body: "<@123> and @here and <#456>" }, "Game");
  assert.deepEqual(sneaky.allowed_mentions, { parse: [] });
  const text = JSON.stringify(sneaky);
  assert.ok(!/@everyone|@here|<@1|<#4/.test(text));
  const quiet = discordMessage({ event: "start", title: "Session 4" }, "The Hollow Court", "https://solp.example/games/g");
  assert.equal(quiet.content, undefined);
  assert.deepEqual(quiet.allowed_mentions, { parse: [] });
  assert.equal(quiet.embeds[0].title, "The Hollow Court starts now");
  assert.equal(quiet.embeds[0].url, "https://solp.example/games/g");
  const loud = discordMessage({ event: "start" }, "G", undefined, { mentionHere: true });
  assert.equal(loud.content, "@here");
  assert.deepEqual(loud.allowed_mentions, { parse: ["everyone"] });
});

test("a poll shows each time as a Discord timestamp, in every reader's own time zone", () => {
  const m = discordMessage({ event: "poll", title: "Session 5", times: [1_800_000_000_000, 1_800_086_400_000] }, "G");
  assert.match(m.embeds[0].description!, /1\. <t:1800000000:F>\n2\. <t:1800086400:F>/);
  const q = discordMessage({ event: "quests", kind: "quest", quest: "Find the heir", text: "Someone took her." }, "G");
  assert.equal(q.embeds[0].title, "🧭 New quest: Find the heir");
});

test("quest news: a quest shared with everyone posts once, then each clue revealed in it; quests for some players never post", async () => {
  const { questNews } = await import("../shared/discord.ts");
  const clue = (id: string, revealed: boolean, text = id) => ({ id, text, revealed });
  const base = { title: "Find the heir", body: "Someone took her.", visibility: "gm" as const, clues: [clue("a", false), clue("b", true)] };
  assert.deepEqual(questNews(base, { ...base, clues: [clue("a", true), clue("b", true)] }), []);
  // Shared with everyone: the quest posts; clues already revealed go with it, not as clue posts.
  assert.deepEqual(questNews(base, { ...base, visibility: "all" }), [{ event: "quests", kind: "quest", quest: "Find the heir", text: "Someone took her." }]);
  const shared = { ...base, visibility: "all" as const };
  assert.deepEqual(questNews(shared, { ...shared, clues: [clue("a", true), clue("b", true)] }), [{ event: "quests", kind: "clue", quest: "Find the heir", text: "a" }]);
  // Hiding a clue again, or a quest shared with only some players, posts nothing.
  assert.deepEqual(questNews(shared, { ...shared, clues: [clue("a", false), clue("b", false)] }), []);
  const some = { ...base, visibility: "some" as const };
  assert.deepEqual(questNews(some, { ...some, clues: [clue("a", true), clue("b", true)] }), []);
});

test("the notice says which events post, in words", async () => {
  const { discordEventLabels } = await import("../shared/discord.ts");
  assert.equal(discordEventLabels(game({ discord: { connectedAt: 1, events: { recap: true, combat: true } } })), "session recaps, combat summaries");
  assert.equal(discordEventLabels(game({ discord: { events: { recap: true } } })), "");
});
