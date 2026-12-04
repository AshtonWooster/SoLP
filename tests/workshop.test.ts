// The Workshop's shared checks (shared/workshop.ts, shared/credit.ts). Run with `npm run test:engine`.
// What the Cloud Functions do with them is in tests/workshopFn.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEffect } from "../shared/effects.ts";
import { cleanImportedMap } from "../shared/maps.ts";
import { newEntry } from "../shared/library.ts";
import { buildPackage, findClashes, planImport, type SolpPackage } from "../shared/packages.ts";
import { blankCharacter, blankNpc, cleanTemplate, normalizeNpc } from "../shared/ruleset.ts";
import { cleanVfx } from "../shared/vfx.ts";
import { playersCanAddWorkshopCharacters, playersCanPublishCharacter, type GameDoc } from "../shared/types.ts";
import {
  afterRating,
  cleanPublicName,
  cleanTags,
  contentProblems,
  creditLine,
  guessType,
  isAutomated,
  outsideLinks,
  playerSheetFromWorkshop,
  listingFlags,
  rankRange,
  rasterType,
  searchWord,
  searchWords,
  stripImageMetadata,
  takeLimit,
  typeFits,
  LIMITS,
  badgeFor,
  soundsLikeStaff,
  commentPage,
  COMMENT_PAGE,
} from "../shared/workshop.ts";

const pkg = (contents: SolpPackage["contents"]): SolpPackage => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents });

test("a listing shows once a version is approved and it isn't hidden; unlisted ones only by link", () => {
  assert.deepEqual(listingFlags({ version: 0, hidden: false, unlisted: false }), { visible: false, listed: false });
  assert.deepEqual(listingFlags({ version: 1, hidden: false, unlisted: false }), { visible: true, listed: true });
  assert.deepEqual(listingFlags({ version: 1, hidden: false, unlisted: true }), { visible: true, listed: false });
  assert.deepEqual(listingFlags({ version: 3, hidden: true, unlisted: false }), { visible: false, listed: false });
});

test("tags, search words and public names are cleaned; a public name is never an email", () => {
  assert.deepEqual(cleanTags("Boss Fight, district 23 ,, boss fight, ☠"), ["boss-fight", "district-23"]);
  assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 8);
  assert.deepEqual(searchWords("The Smoke War: Act 1", ["boss-fight"]), ["the", "smoke", "war", "act", "boss", "fight", "boss-fight"]);
  assert.equal(searchWord("  Smoke war"), "smoke");
  assert.equal(cleanPublicName("  Ada  Lovelace "), "Ada Lovelace");
  assert.equal(cleanPublicName("ada@example.com"), "");
  assert.equal(creditLine("Ada"), "From the Workshop, by Ada · CC BY-NC 4.0");
});

test("what a package can publish: no scenes, music, handouts or GM notes; images inside the package", () => {
  const thug = normalizeNpc({ ...blankNpc(), name: "Thug", rank: 7 });
  assert.deepEqual(contentProblems(pkg({ npcs: { a: thug } }), "npc"), []);
  assert.match(contentProblems(pkg({}), "map").join(" "), /empty/);
  assert.match(contentProblems(pkg({ npcs: { a: thug }, scenes: { s: { id: "s", name: "S" } } }), "npc").join(" "), /Scenes/);
  assert.match(contentProblems(pkg({ npcs: { a: thug }, playlists: { p: { id: "p", name: "P", tracks: [] } } }), "npc").join(" "), /Music/);
  const doc = newEntry("doc", { name: "Handout", now: 1, body: "x" });
  assert.match(contentProblems(pkg({ library: { d: doc } }), "campaign").join(" "), /random tables and encounters/);
  assert.deepEqual(contentProblems(pkg({ library: { t: newEntry("table", { name: "Loot", now: 1 }) } }), "table"), []);
  const linked = normalizeNpc({ ...thug, portrait: "https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/games%2Fg%2Fp.png?alt=media" });
  assert.match(contentProblems(pkg({ npcs: { a: linked } }), "npc").join(" "), /images in the package/);
  const tracked = normalizeNpc({ ...thug, portrait: "https://tracker.example/pixel.png" });
  assert.match(contentProblems(pkg({ npcs: { a: tracked } }), "npc").join(" "), /links to other websites/);
  assert.match(contentProblems(pkg({ npcs: { a: thug } }), "map").join(" "), /doesn't hold a map/);
  const sheet = blankCharacter("p1", "Roland");
  assert.match(contentProblems(pkg({ characters: { p1: sheet } }), "npc").join(" "), /Character listing/);
  assert.match(contentProblems(pkg({ characters: { p1: sheet, p2: sheet } }), "character").join(" "), /one player character/);
});

test("the publish form guesses the listing's type; types must fit the package", () => {
  const thug = normalizeNpc({ ...blankNpc(), name: "Thug", rank: 7 });
  const boss = normalizeNpc({ ...blankNpc(), name: "Boss", rank: 3 });
  const burn = cleanEffect({ name: "Burn", kind: "status", rules: [{ when: "turnEnd", actions: [{ type: "damage", amount: 1 }] }] });
  assert.equal(guessType(pkg({ npcs: { a: thug }, effects: { e: burn } })), "npc");
  assert.equal(guessType(pkg({ maps: { m: { id: "m", name: "M", width: 4, height: 4, tokens: {}, positions: {} } } })), "map");
  assert.equal(guessType(pkg({ library: { e: newEntry("encounter", { name: "Ambush", now: 1 }) }, npcs: { a: thug } })), "encounter");
  assert.equal(guessType(pkg({ characters: { p1: blankCharacter("p1", "R") } })), "character");
  assert.equal(guessType(pkg({ items: { i: cleanTemplate({ name: "Knife" })! }, vfx: { v: cleanVfx({ name: "Glow" }) } })), "campaign");
  assert.ok(typeFits("campaign", pkg({ npcs: { a: thug } })));
  assert.ok(!typeFits("vfx", pkg({ npcs: { a: thug } })));
  assert.deepEqual(rankRange(pkg({ npcs: { a: thug, b: boss } })), { rankMin: 3, rankMax: 7 });
  assert.equal(isAutomated(pkg({ effects: { e: burn } })), true);
  assert.equal(isAutomated(pkg({ effects: { e: cleanEffect({ name: "Note", kind: "passive" }) } })), false);
});

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function pngChunk(name: string, data: number[]): number[] {
  const len = data.length;
  return [(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...[...name].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
}

test("only raster images count, and what a camera wrote beside the picture is taken out", () => {
  assert.equal(rasterType(new Uint8Array(PNG_SIG)), "image/png");
  assert.equal(rasterType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(rasterType(new TextEncoder().encode("GIF89a")), "image/gif");
  assert.equal(rasterType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.equal(rasterType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')), undefined);
  assert.equal(rasterType(new Uint8Array([0x49, 0x44, 0x33, 4])), undefined, "an mp3");
  // A JPEG with an EXIF segment (APP1, where GPS lives) and a comment.
  const app0 = [0xff, 0xe0, 0, 4, 1, 2];
  const exif = [0xff, 0xe1, 0, 6, 0x47, 0x50, 0x53, 0x21];
  const com = [0xff, 0xfe, 0, 3, 0x68];
  const scan = [0xff, 0xda, 0, 2, 9, 9, 9, 0xff, 0xd9];
  const jpeg = new Uint8Array([0xff, 0xd8, ...app0, ...exif, ...com, ...scan]);
  assert.deepEqual([...stripImageMetadata(jpeg)], [0xff, 0xd8, ...app0, ...scan]);
  const png = new Uint8Array([...PNG_SIG, ...pngChunk("IHDR", [1, 2]), ...pngChunk("tEXt", [65, 66]), ...pngChunk("eXIf", [1]), ...pngChunk("IDAT", [7]), ...pngChunk("IEND", [])]);
  assert.deepEqual([...stripImageMetadata(png)], [...PNG_SIG, ...pngChunk("IHDR", [1, 2]), ...pngChunk("IDAT", [7]), ...pngChunk("IEND", [])]);
  const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 200]);
  assert.equal(stripImageMetadata(broken), broken, "damaged files are left as they were");
});

test("rate limits: so many in the window, then a wait that ends as the oldest turn ages out", () => {
  let limits = {};
  const { n, ms } = LIMITS.comment;
  for (let i = 0; i < n; i++) {
    const got = takeLimit(limits, "comment", 1000 + i);
    assert.ok(got.ok);
    limits = got.next;
  }
  const refused = takeLimit(limits, "comment", 2000);
  assert.equal(refused.ok, false);
  assert.ok(!refused.ok && refused.minutes === 60);
  assert.ok(takeLimit(limits, "comment", 1000 + ms + 1).ok, "an hour later there's room again");
  assert.ok(takeLimit(limits, "report", 2000).ok, "each thing has its own limit");
});

test("one rating per account: changing or taking it back moves the totals", () => {
  let l = { ratingSum: 0, ratingCount: 0 };
  l = afterRating(l, 0, 4);
  l = afterRating(l, 0, 5);
  assert.deepEqual(l, { ratingSum: 9, ratingCount: 2, ratingAvg: 4.5 });
  l = afterRating(l, 4, 2);
  assert.deepEqual(l, { ratingSum: 7, ratingCount: 2, ratingAvg: 3.5 });
  assert.deepEqual(afterRating(l, 5, 0), { ratingSum: 2, ratingCount: 1, ratingAvg: 2 });
});

test("added copies keep their Workshop credit through every editor's clean-up, and carry it in a new export", () => {
  const credit = creditLine("Ada");
  assert.equal(normalizeNpc({ ...blankNpc(), name: "T", credit }).credit, credit);
  assert.equal(cleanTemplate({ name: "Knife", credit })!.credit, credit);
  assert.equal(cleanEffect({ name: "Burn", kind: "status", credit }).credit, credit);
  assert.equal(cleanVfx({ name: "Glow", credit }).credit, credit);
  assert.equal(cleanImportedMap({ id: "m1", name: "M", credit })!.credit, credit);
  assert.equal(normalizeNpc({ ...blankNpc(), name: "T" }).credit, undefined);
  // A package with a credit stamps it on what has none, and keeps any older credit as it was.
  const older = "From the Workshop, by Bea · CC BY-NC 4.0";
  const p = { ...pkg({ npcs: { a: normalizeNpc({ ...blankNpc(), name: "A" }), b: normalizeNpc({ ...blankNpc(), name: "B", credit: older }) } }), credit };
  const plan = planImport(p, {}, {}, { newId: () => Math.random().toString(36).slice(2), now: 1, by: "gm" });
  assert.deepEqual(plan.writes.map((w) => w.doc.credit).sort(), [credit, older].sort());
  // Exported again from the new game, the credit goes along.
  const game = { npcs: Object.fromEntries(plan.writes.map((w) => [w.id, w.doc])) } as never;
  const again = buildPackage(game, plan.writes.map((w) => ({ kind: "npcs" as const, id: w.id })), { name: "Again", now: 2 }).pkg;
  assert.deepEqual(Object.values(again.contents.npcs!).map((n) => n.credit).sort(), [credit, older].sort());
});

test("a player character in a package goes to a person, not a library, and never clashes", () => {
  const sheet = { ...blankCharacter("p1", "Roland"), pendingEdits: { stats: {} }, loadedAmmo: "x" };
  const p = pkg({ characters: { p1: sheet } });
  assert.deepEqual(findClashes(p, { characters: { other: blankCharacter("p2", "Roland") } }), []);
  const plan = planImport(p, {}, {}, { newId: () => "n1", now: 5, by: "gm" });
  assert.equal(plan.writes.length, 0);
  assert.equal(plan.characters.length, 1);
  assert.equal(plan.characters[0].doc.name, "Roland");
  assert.equal(plan.characters[0].doc.pendingEdits, undefined, "nothing waiting for another game's GM");
  assert.equal(plan.characters[0].doc.loadedAmmo, undefined);
});

test("adding Workshop characters is off by default; publishing is always allowed", () => {
  const game = { name: "G", gmId: "gm", memberIds: ["gm"], members: {}, createdAt: 1 } as unknown as GameDoc;
  assert.equal(playersCanAddWorkshopCharacters(game), false);
  assert.equal(playersCanPublishCharacter(game), true);
  const on = { ...game, settings: { playersAddWorkshopCharacters: true } } as GameDoc;
  assert.equal(playersCanAddWorkshopCharacters(on), true);
  assert.equal(playersCanPublishCharacter({ ...game, settings: { playersPublishCharacter: false } } as unknown as GameDoc), true);
});

test("outside links: whole-string links to other sites are found; links written in text aren't", () => {
  const found = outsideLinks({ a: "https://x.example/a.png", b: ["//cdn.example/b.gif", "see https://x.example for more"], c: { d: "solp-file:files/1.png", e: "plain" } });
  assert.deepEqual([...found].sort(), ["//cdn.example/b.gif", "https://x.example/a.png"]);
});

test("a player's Workshop character keeps Rank and waits for the GM on the parts the GM approves", () => {
  const saved = blankCharacter("p1", "Ann");
  const sheet = { ...blankCharacter("ada", "Roland"), rank: 1, primary: { fortitude: 5, prudence: 5, justice: 5, temperance: 5 }, ahn: 500, pendingEdits: { stats: { primary: {} } } } as never;
  const out = playerSheetFromWorkshop(sheet, saved, ["stats"]);
  assert.deepEqual([out.ownerId, out.name, out.rank, out.ahn], ["p1", "Roland", saved.rank, 500]);
  assert.deepEqual(out.primary, saved.primary);
  assert.deepEqual(out.pendingEdits?.stats?.primary, { fortitude: 5, prudence: 5, justice: 5, temperance: 5 });
  assert.equal(playerSheetFromWorkshop(sheet, saved, []).primary.justice, 5, "nothing locked: it's theirs as it is");
});

test("creating games is rate-limited per account", () => {
  let limits = {};
  for (let i = 0; i < LIMITS.createGame.n; i++) {
    const got = takeLimit(limits, "createGame", 1000 + i);
    assert.ok(got.ok);
    limits = got.next;
  }
  assert.equal(takeLimit(limits, "createGame", 2000).ok, false);
});

test("badges: admins and trusted creators get one; staff-sounding names are spotted", () => {
  assert.equal(badgeFor({ admin: true, trusted: true }), "admin");
  assert.equal(badgeFor({ trusted: true }), "trusted");
  assert.equal(badgeFor({}), undefined);
  for (const n of ["Admin", "SoLP Team", "the_moderator", "Official Ashton", "Seed of Light"]) assert.equal(soundsLikeStaff(n), true, n);
  for (const n of ["Ashton", "Madmin", "Solpiece", "Modest Mouse"]) assert.equal(soundsLikeStaff(n), false, n);
});

test("Workshop comments come a page at a time: newest 20, shown oldest first, with older ones offered", () => {
  assert.equal(COMMENT_PAGE, 20);
  const newestFirst = Array.from({ length: 21 }, (_, i) => 30 - i); // 30 … 10: one more than a page
  const { page, older } = commentPage(newestFirst);
  assert.equal(page.length, 20);
  assert.equal(page[0], 11); // the oldest shown comes first
  assert.equal(page.at(-1), 30);
  assert.equal(older, true);
  assert.deepEqual(commentPage([3, 2, 1]), { page: [1, 2, 3], older: false });
  assert.deepEqual(commentPage([]), { page: [], older: false });
});
