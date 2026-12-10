// Token looks: extra pictures a character's token can switch between. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, ActionError, seatPlayer, type Actor, type SeatProfile } from "../shared/engine.ts";
import { blankNpc, normalizeNpc, npcSpawnData } from "../shared/ruleset.ts";
import { concealToken } from "../shared/secrets.ts";
import { cleanLooks, MAX_LOOKS, tokenLooks } from "../shared/tokenLooks.ts";
import type { TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const p2: Actor = { uid: "p2", role: "player", displayName: "P2" };
const URL_A = "https://example.com/usual.png";
const URL_B = "https://example.com/bleeding.png";
const URL_C = "https://example.com/angry.png";

function profile(extra: Partial<SeatProfile> = {}): SeatProfile {
  return { name: "Roland", max: { maxHp: 30, maxStagger: 20, maxSanity: 15, maxLight: 3 }, justice: 1, portrait: URL_A, ...extra };
}

function emptyTable(): TableState {
  return { map: { name: "m", width: 16, height: 10 }, tokens: {}, log: [] };
}

function seated(looks = [{ name: "Bleeding", url: URL_B }, { name: "Angry", url: URL_C }]) {
  const t = emptyTable();
  seatPlayer(t, p1, profile({ looks }));
  const token = Object.values(t.tokens)[0];
  return { t, token };
}

test("cleanLooks keeps named http(s) pictures, names blank ones, and stops at the limit", () => {
  assert.deepEqual(cleanLooks(undefined), []);
  assert.deepEqual(cleanLooks([{ name: " Hurt ", url: URL_B }, { name: "x", url: "javascript:alert(1)" }, { url: URL_C }, "junk"]), [
    { name: "Hurt", url: URL_B },
    { name: "Look 2", url: URL_C },
  ]);
  const many = Array.from({ length: 20 }, (_, i) => ({ name: `L${i}`, url: `https://example.com/${i}.png` }));
  assert.equal(cleanLooks(many).length, MAX_LOOKS);
});

test("a character with no extra looks gives its token nothing new", () => {
  assert.equal(tokenLooks(URL_A, []), undefined);
  const t = emptyTable();
  seatPlayer(t, p1, profile());
  const token = Object.values(t.tokens)[0];
  assert.equal(token.portrait, URL_A);
  assert.equal("looks" in token, false);
  assert.equal("look" in token, false);
});

test("a seated player's token carries the usual portrait first, then the sheet's looks", () => {
  const { token } = seated();
  assert.deepEqual(token.looks?.map((l) => l.name), ["Usual", "Bleeding", "Angry"]);
  assert.equal(token.portrait, URL_A);
  assert.equal(token.look, undefined);
});

test("a player switches their own token's look, and back to the usual one", () => {
  const { t, token } = seated();
  assert.equal(applyAction(t, { type: "setLook", tokenId: token.id, look: 1 }, p1), true);
  assert.equal(token.portrait, URL_B);
  assert.equal(token.look, 1);
  assert.equal(applyAction(t, { type: "setLook", tokenId: token.id, look: 1 }, p1), false, "same look: nothing changes");
  applyAction(t, { type: "setLook", tokenId: token.id, look: 0 }, p1);
  assert.equal(token.portrait, URL_A);
  assert.equal("look" in token, false);
});

test("only the token's player or the GM can switch its look, and only to a look it has", () => {
  const { t, token } = seated();
  assert.throws(() => applyAction(t, { type: "setLook", tokenId: token.id, look: 2 }, p2), ActionError);
  assert.throws(() => applyAction(t, { type: "setLook", tokenId: token.id, look: 9 }, gm), ActionError);
  assert.throws(() => applyAction(t, { type: "setLook", tokenId: token.id, look: -1 }, gm), ActionError);
  assert.equal(applyAction(t, { type: "setLook", tokenId: token.id, look: 2 }, gm), true);
  assert.equal(token.portrait, URL_C);
});

test("a token with no looks can't switch", () => {
  const t = emptyTable();
  seatPlayer(t, p1, profile());
  const token = Object.values(t.tokens)[0];
  assert.throws(() => applyAction(t, { type: "setLook", tokenId: token.id, look: 1 }, p1), /no other looks/);
});

test("syncing the sheet keeps the chosen look, even when the list is reordered", () => {
  const { t, token } = seated();
  applyAction(t, { type: "setLook", tokenId: token.id, look: 1 }, p1);
  assert.equal(seatPlayer(t, p1, profile({ looks: [{ name: "Bleeding", url: URL_B }, { name: "Angry", url: URL_C }] })), false, "nothing changed");
  seatPlayer(t, p1, profile({ looks: [{ name: "Angry", url: URL_C }, { name: "Bleeding", url: URL_B }] }));
  assert.equal(token.portrait, URL_B);
  assert.equal(token.look, 2);
});

test("a look removed from the sheet falls back to the usual portrait", () => {
  const { t, token } = seated();
  applyAction(t, { type: "setLook", tokenId: token.id, look: 1 }, p1);
  assert.equal(seatPlayer(t, p1, profile({ looks: [{ name: "Angry", url: URL_C }] })), true);
  assert.equal(token.portrait, URL_A);
  assert.equal(token.look, undefined);
  // Every look removed: the token goes back to how tokens were before looks.
  applyAction(t, { type: "setLook", tokenId: token.id, look: 1 }, p1);
  assert.equal(seatPlayer(t, p1, profile({ looks: [] })), true);
  assert.equal(token.portrait, URL_A);
  assert.equal("looks" in token, false);
  assert.equal("look" in token, false);
});

test("a changed usual portrait still reaches a token with looks", () => {
  const { t, token } = seated();
  seatPlayer(t, p1, profile({ portrait: "https://example.com/new.png", looks: [{ name: "Bleeding", url: URL_B }] }));
  assert.equal(token.portrait, "https://example.com/new.png");
  assert.equal(token.looks?.[0].url, "https://example.com/new.png");
});

test("the GM's characters keep their looks, and placed copies can switch", () => {
  const npc = normalizeNpc({ ...blankNpc(), name: "Rat", portrait: URL_A, looks: [{ name: "Enraged", url: URL_C }, { name: "", url: "not a url" }] });
  assert.deepEqual(npc.looks, [{ name: "Enraged", url: URL_C }]);
  assert.equal("looks" in normalizeNpc({ ...blankNpc(), name: "Plain" }), false);
  const data = npcSpawnData(npc, {});
  assert.deepEqual(data.looks, [{ name: "Enraged", url: URL_C }]);
  const t = emptyTable();
  applyAction(t, { type: "spawnEnemy", templateId: "rat", template: data, x: 3, y: 3 }, gm);
  const rat = Object.values(t.tokens)[0];
  assert.deepEqual(rat.looks?.map((l) => l.name), ["Usual", "Enraged"]);
  applyAction(t, { type: "setLook", tokenId: rat.id, look: 1 }, gm);
  assert.equal(rat.portrait, URL_C);
});

test("players' copy of a GM character shows its current picture but not its other looks", () => {
  const rat: Token = {
    id: "rat", name: "Rat", side: "enemy", x: 0, y: 0, color: "#f00",
    resources: { hp: 1, maxHp: 1, stagger: 1, maxStagger: 1, light: 1, maxLight: 1, sanity: 0, maxSanity: 1 },
    portrait: URL_C, looks: [{ name: "Usual", url: URL_A }, { name: "Phase two", url: URL_C }], look: 1,
  };
  const seen = concealToken(rat);
  assert.equal(seen.portrait, URL_C);
  assert.equal("looks" in seen, false);
  assert.equal("look" in seen, false);
});
