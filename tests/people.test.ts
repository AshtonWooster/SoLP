// People and factions in the Campaign library (shared/people.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { canPopup, entryPopup, type LibraryEntry, newEntry, searchLibrary } from "../shared/library.ts";
import {
  cleanCard,
  cleanGmDoc,
  cleanRep,
  clampRep,
  DEFAULT_REP_LABELS,
  factionCard,
  membersOf,
  peopleBoard,
  personNpc,
  publicCard,
  repLabel,
  repNumber,
  shiftRep,
  tiesOf,
} from "../shared/people.ts";
import { type GameDoc, playersCanSeeReputation } from "../shared/types.ts";

const profile = {
  role: "Fixer",
  faction: "hana",
  location: "District 12",
  met: "Session 3, at the noodle shop",
  portrait: "https://x/olivier.png",
  npc: "olivierTemplate",
};

test("hidden parts never reach players: the card holds only what's shown, never notes or the character", () => {
  // Defaults: portrait and role shown; faction, location and where you met hidden.
  assert.deepEqual(publicCard(profile, {}), { role: "Fixer", portrait: "https://x/olivier.png" });
  assert.deepEqual(publicCard(profile, { faction: true, location: true, met: true, portrait: false, role: false }), {
    faction: "hana",
    location: "District 12",
    met: "Session 3, at the noodle shop",
  });
  const everything = publicCard(profile, { portrait: true, role: true, faction: true, location: true, met: true });
  assert.equal("npc" in everything, false, "the character template is the GM's");
  assert.equal("notes" in everything, false);
  assert.deepEqual(publicCard({ ...profile, notes: "Secretly a Thumb" } as never, { portrait: false, role: false }), {}, "anything else is dropped");
  assert.deepEqual(publicCard(undefined, undefined), {});
});

test("profiles and cards keep only known fields, trimmed, with safe links", () => {
  assert.deepEqual(cleanCard({ role: "  Fixer  ", portrait: "javascript:alert(1)", emblem: "https://x/e.png", extra: 1 }), { role: "Fixer", emblem: "https://x/e.png" });
  assert.deepEqual(cleanGmDoc({ profile: { role: "x".repeat(200), faction: "../evil" }, reveal: { role: "yes", met: true }, notes: 5 }), {
    profile: { role: "x".repeat(120) },
    reveal: { met: true },
    notes: "",
  });
  assert.deepEqual(factionCard("https://x/e.png"), { emblem: "https://x/e.png" });
  assert.deepEqual(factionCard(""), {}, "removing the emblem");
});

test("reputation stays in its range, with a label for every step", () => {
  assert.equal(clampRep(9), 3);
  assert.equal(clampRep(-9), -3);
  assert.equal(clampRep(1.6), 2);
  assert.equal(clampRep("2"), 0);
  assert.equal(clampRep(Number.NaN), 0);
  const rep = cleanRep({ value: 2, labels: ["Enemies", "", 3] });
  assert.equal(rep.labels.length, 7);
  assert.deepEqual(rep.labels.slice(0, 3), ["Enemies", DEFAULT_REP_LABELS[1], DEFAULT_REP_LABELS[2]]);
  assert.equal(repLabel(rep), "Trusted");
  assert.equal(shiftRep(rep, 5).value, 3, "raising past the top stops at the top");
  assert.equal(shiftRep(cleanRep({ value: -3 }), -1).value, -3, "lowering past the bottom stops at the bottom");
  assert.deepEqual(cleanRep(undefined), { value: 0, labels: DEFAULT_REP_LABELS });
  assert.deepEqual([repNumber(2), repNumber(0), repNumber(-1)], ["+2", "0", "−1"]);
});

const entry = (kind: LibraryEntry["kind"], name: string, more: Partial<LibraryEntry> = {}): LibraryEntry => ({ ...newEntry(kind, { name, now: 1 }), ...more });

test("the board puts people under their faction (the GM's by profile, players' by what's shown), then the rest", () => {
  const entries: Record<string, LibraryEntry> = {
    hana: entry("faction", "Hana Association"),
    rats: entry("faction", "Rats"),
    olivier: entry("person", "Olivier", { card: { role: "Fixer", faction: "hana" }, body: "Owes [[Rat leader]] a favour. Works with [[Hana Association]]." }),
    ratLeader: entry("person", "Rat leader", { card: {} }),
    lore: entry("doc", "Rat leader"),
  };
  // Players: the rat leader's faction isn't shown, so he's in no faction.
  assert.deepEqual(
    peopleBoard(entries).map((c) => [c.name, c.members.map(([id]) => id)]),
    [
      ["Hana Association", ["olivier"]],
      ["Rats", []],
      ["No faction", ["ratLeader"]],
    ],
  );
  // The GM: from the profiles.
  const gmFaction = (id: string, e: LibraryEntry) => ({ ratLeader: "rats" })[id as "ratLeader"] ?? e.card?.faction;
  assert.deepEqual(
    membersOf(entries, "rats", gmFaction).map(([id]) => id),
    ["ratLeader"],
  );
  assert.equal(peopleBoard(entries, gmFaction).some((c) => c.faction === ""), false, "nobody left over");
  // Ties come from [[links]] to people and factions; a person link beats a same-named doc only if it's a person.
  assert.deepEqual(
    tiesOf(entries, "olivier").map(([id]) => id),
    ["hana"],
    "[[Rat leader]] resolves to the document of that name first, which isn't a person",
  );
  delete entries.lore;
  assert.deepEqual(tiesOf(entries, "olivier").map(([id]) => id).sort(), ["hana", "ratLeader"]);
  // A person in a faction that's gone, or not shared, is in no faction.
  assert.deepEqual(peopleBoard({ p: entry("person", "Lone", { card: { faction: "gone" } }) }).map((c) => c.name), ["No faction"]);
});

test("a person linked to a character template can be placed, until that template is deleted", () => {
  const templates = { olivierTemplate: { name: "Olivier" } };
  assert.equal(personNpc(profile, templates), "olivierTemplate");
  assert.equal(personNpc(profile, {}), undefined, "deleted");
  assert.equal(personNpc({ role: "Fixer" }, templates), undefined, "no character picked");
  assert.equal(personNpc(profile, undefined), undefined, "still loading");
});

test("people and factions are library entries: a description, a card, search and popups", () => {
  const p = newEntry("person", { now: 1 });
  assert.equal(p.name, "New person");
  assert.equal(p.body, "");
  assert.deepEqual(p.card, {});
  assert.equal(newEntry("faction", { now: 1 }).name, "New faction");
  assert.equal("card" in newEntry("doc", { now: 1 }), false, "documents have no card");
  const olivier = entry("person", "Olivier", { card: { role: "Fixer", portrait: "https://x/o.png" }, body: "Runs errands." });
  assert.equal(canPopup(olivier), true);
  assert.deepEqual(entryPopup(olivier, 500), { title: "Olivier", text: "Fixer\n\nRuns errands.", image: "https://x/o.png" });
  assert.deepEqual(
    searchLibrary({ olivier, other: entry("doc", "Notes") }, "fixer").map(([id]) => id),
    ["olivier"],
    "what's on the card is searchable",
  );
});

test("Players can see faction reputation is off by default", () => {
  assert.equal(playersCanSeeReputation(undefined), false);
  assert.equal(playersCanSeeReputation({ settings: {} } as GameDoc), false);
  assert.equal(playersCanSeeReputation({ settings: { playersSeeReputation: true } } as GameDoc), true);
});
