// What library entries are about, read from their rules (shared/facets.ts): the filters on the
// Passive picker, the Effects page, the status lens and Workshop listings. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEffect, type EffectDef, type Rule } from "../shared/effects.ts";
import { contentLines } from "../shared/workshop.ts";
import {
  cleanStatusTags,
  cleanBuildTags,
  cleanTeasers,
  costBucket,
  effectFacets,
  emptyFacetFilter,
  facetCounts,
  filterCount,
  groupEntries,
  libraryFacets,
  matchesFacets,
  overBudget,
  statusesInText,
  tagCounts,
  teaserRoles,
  teasersOf,
} from "../shared/facets.ts";

const status = (name: string): EffectDef => ({ name, kind: "status", decay: "none", rules: [] });
const rule = (r: Partial<Rule>): Rule => ({ id: "r", when: "hit", checks: [], actions: [], ...r });
const passive = (name: string, rules: Rule[], extra: Partial<EffectDef> = {}): EffectDef => ({ name, kind: "passive", decay: "none", cost: 1, slot: "weapon", rules, ...extra });

const library: Record<string, EffectDef> = {
  burn: status("Burn"),
  bleed: status("Bleed"),
  poise: status("Poise"),
  kindling: passive("Kindling Edge", [rule({ actions: [{ kind: "give", effectId: "burn", target: { who: "them" }, amount: { kind: "number", n: 1 } }] })]),
  stoke: passive("Stoke the Flames", [rule({ actions: [{ kind: "extraDamage", amount: { kind: "effectStacks", effectId: "burn", whose: "them", n: 1, per: 3 } }] })], { cost: 2 }),
  ward: passive("Fireproof Lining", [rule({ when: "turnEnd", actions: [{ kind: "clear", effectId: "burn", target: { who: "me" }, amount: { kind: "number", n: 0 } }] })], { slot: "armor", cost: 3 }),
  resolve: passive("Smoldering Resolve", [rule({ when: "clashWin", checks: [{ kind: "effect", effectId: "burn", whose: "them", n: 1, cmp: "atLeast" }], actions: [{ kind: "give", effectId: "poise", target: { who: "me" }, amount: { kind: "number", n: 2 } }] })]),
  words: passive("Old Habit", [], { note: "When you hit, inflict 2 Bleed. Immune to Burn." }),
  redMist: passive("Red Mist", [rule({ actions: [{ kind: "extraDamage", amount: { kind: "number", n: 2 } }, { kind: "loseSanity", target: { who: "me" }, amount: { kind: "number", n: 1 } }] })], { cost: -1, slot: "augment" }),
};
const facets = libraryFacets(library);

test("statuses and their roles are read from the rules", () => {
  assert.deepEqual(facets.kindling.statuses, { burn: { roles: ["gives"] } });
  assert.deepEqual(facets.stoke.statuses, { burn: { roles: ["paysOff"] } }, "for every X stacks pays it off");
  assert.deepEqual(facets.ward.statuses, { burn: { roles: ["guards"] } });
  assert.deepEqual(facets.resolve.statuses, { burn: { roles: ["paysOff"] }, poise: { roles: ["gives"] } }, "a check pays off, a gain gives");
  assert.deepEqual(facets.burn.statuses, {}, "a status isn't about itself");
});

test("when it fires, what it does and the resources it touches", () => {
  assert.deepEqual(facets.kindling.when, ["hitting"]);
  assert.deepEqual(facets.resolve.when, ["clashing"]);
  assert.deepEqual(facets.ward.when, ["turn"]);
  assert.deepEqual(facets.words.when, ["always"], "a words-only Passive has no trigger");
  assert.deepEqual(facets.stoke.does, ["damage"]);
  assert.deepEqual(facets.redMist.does, ["damage"], "losing my own Sanity is a price, not what it does");
  assert.ok(facets.redMist.resources.includes("sanity"));
  assert.equal(facets.words.automated, false);
  assert.equal(facets.kindling.automated, true);
});

test("words-only entries get statuses from their words, guessed", () => {
  assert.deepEqual(facets.words.statuses, { bleed: { roles: ["gives"], guessed: true }, burn: { roles: ["guards"], guessed: true } });
  assert.deepEqual(statusesInText("Deals more damage to targets with Burn.", library), { burn: "paysOff" });
  assert.deepEqual(statusesInText("Burnished blade", library), {}, "whole words only");
  assert.deepEqual(statusesInText("", library), {});
});

test("statuses picked by hand add to the rules, and replace guesses from words", () => {
  const picked = effectFacets({ ...library.words, statusTags: [{ effectId: "poise", role: "paysOff" }] }, library);
  assert.deepEqual(picked.statuses, { poise: { roles: ["paysOff"] } });
  const both = effectFacets({ ...library.kindling, statusTags: [{ effectId: "burn", role: "paysOff" }] }, library);
  assert.deepEqual(both.statuses.burn.roles, ["gives", "paysOff"]);
});

test("build tags and hand-picked statuses are cleaned, and old entries stay the same", () => {
  assert.deepEqual(cleanBuildTags([" Pyro  mancer ", "pyro mancer", "", 7, "x".repeat(50)]), ["Pyro mancer", "7", "x".repeat(30)]);
  assert.equal(cleanBuildTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 8);
  assert.deepEqual(cleanStatusTags([{ effectId: "burn", role: "gives" }, { effectId: "burn", role: "gives" }, { effectId: "x", role: "nope" }, null]), [{ effectId: "burn", role: "gives" }]);
  for (const d of Object.values(library)) assert.deepEqual(cleanEffect(d), d, `${d.name} is unchanged by cleaning`);
  const tagged = cleanEffect({ ...library.kindling, tags: ["Pyromancer"], statusTags: [{ effectId: "burn", role: "paysOff" }] });
  assert.deepEqual(tagged.tags, ["Pyromancer"]);
  assert.deepEqual(tagged.statusTags, [{ effectId: "burn", role: "paysOff" }]);
  assert.equal("tags" in cleanEffect({ ...library.kindling, tags: [] }), false, "no empty field is saved");
});

test("filters: groups AND, options within a group OR; search reads the rules too", () => {
  const all = Object.entries(library).filter(([, d]) => d.kind === "passive");
  const run = (f: Partial<ReturnType<typeof emptyFacetFilter>>) =>
    all.filter(([id, d]) => matchesFacets(d, facets[id], { ...emptyFacetFilter(), ...f }, { described: id === "stoke" ? "deals damage for every 3 burn" : "" })).map(([id]) => id);
  assert.deepEqual(run({ statuses: ["burn"] }), ["kindling", "stoke", "ward", "resolve", "words"]);
  assert.deepEqual(run({ statuses: ["burn"], role: "paysOff" }), ["stoke", "resolve"]);
  assert.deepEqual(run({ statuses: ["burn", "bleed"], role: "gives" }), ["kindling", "words"]);
  assert.deepEqual(run({ statuses: ["burn"], when: ["hitting"] }), ["kindling", "stoke"]);
  assert.deepEqual(run({ costs: ["neg"] }), ["redMist"]);
  assert.deepEqual(run({ text: "burn" }), ["stoke", "words"], "name, words and the rule sentence");
  assert.deepEqual(run({ automatedOnly: true, does: ["damage"] }), ["stoke", "redMist"]);
  assert.equal(filterCount({ ...emptyFacetFilter(), statuses: ["burn"], when: ["hitting"], maxCost: 2 }), 3);
});

test("counts say how many each option would show, the rest of the filter kept", () => {
  const entries = Object.entries(library)
    .filter(([, d]) => d.kind === "passive")
    .map(([id, d]) => [id, d, facets[id]] as [string, EffectDef, (typeof facets)[string]]);
  const counts = facetCounts(entries, { ...emptyFacetFilter(), statuses: ["poise"], when: ["hitting"] }, "when", (_d, f) => f.when);
  assert.deepEqual(counts, { clashing: 1 }, "only Smoldering Resolve is about Poise");
  const byStatus = facetCounts(entries, emptyFacetFilter(), "statuses", (_d, f) => Object.keys(f.statuses));
  assert.equal(byStatus.burn, 5);
});

test("budget: over the Cost left is flagged, Negative Passives never are", () => {
  assert.equal(overBudget(library.ward, 2), true);
  assert.equal(overBudget(library.stoke, 2), false);
  assert.equal(overBudget(library.redMist, 0), false);
  assert.equal(overBudget(library.ward, undefined), false);
  assert.equal(costBucket(-2), "neg");
  assert.equal(costBucket(5), "3+");
});

test("grouping by When, Status, Slot and Cost", () => {
  const entries = Object.entries(library)
    .filter(([, d]) => d.kind === "passive")
    .map(([id, d]) => [id, d, facets[id]] as [string, EffectDef, (typeof facets)[string]]);
  assert.deepEqual(
    groupEntries(entries, "when", library).map((g) => [g.key, g.items.length]),
    [["clashing", 1], ["hitting", 3], ["turn", 1], ["always", 1]],
  );
  const byStatus = groupEntries(entries, "status", library);
  assert.equal(byStatus[0].label, "Burn");
  assert.equal(byStatus.at(-1)!.key, "~none", "entries about no status come last");
  assert.deepEqual(groupEntries(entries, "slot", library).map((g) => g.key), ["augment", "weapon", "armor"]);
  assert.equal(groupEntries(entries, "none", library)[0].items.length, entries.length);
});

test("teasers say only kind, slot and statuses of hidden entries players can see", () => {
  const lib = { ...library, secretStatus: status("Doom"), boss: passive("Boss Brand", [rule({ actions: [{ kind: "give", effectId: "burn", target: { who: "them" }, amount: { kind: "number", n: 3 } }, { kind: "give", effectId: "secretStatus", target: { who: "them" }, amount: { kind: "number", n: 1 } }] })]) };
  const teasers = teasersOf(lib, new Set(["boss", "secretStatus", "redMist"]));
  assert.deepEqual(teasers, [{ k: "passive", slot: "weapon", s: { burn: "g" } }], "no name, no words, no hidden status; an entry about no status isn't teased");
  assert.deepEqual(teaserRoles(teasers[0], "burn"), ["gives"]);
  assert.deepEqual(cleanTeasers([{ k: "passive", slot: "weapon", s: { burn: "g", x: "zz" }, name: "leak" }, { k: "status", s: {} }, "junk"]), [{ k: "passive", slot: "weapon", s: { burn: "g" } }]);
  assert.deepEqual(teasersOf(library, new Set()), [], "nothing hidden, nothing teased");
});

test("Workshop: build tags are counted and contents lines carry tags and statuses", () => {
  const defs = [{ ...library.kindling, tags: ["Pyromancer"] }, { ...library.stoke, tags: ["pyromancer", "Duelist"] }, library.ward];
  assert.deepEqual(tagCounts(defs), [{ tag: "Pyromancer", n: 2 }, { tag: "Duelist", n: 1 }]);
  const lines = contentLines({
    format: "solp-package",
    version: 1,
    name: "Fire set",
    createdAt: 0,
    contents: { effects: { burn: library.burn, kindling: { ...library.kindling, tags: ["Pyromancer"] }, words: library.words } },
  } as never);
  assert.deepEqual(lines.find((l) => l.name === "Kindling Edge"), { kind: "effects", name: "Kindling Edge", tags: ["Pyromancer"], st: ["Burn"], ek: "passive" });
  assert.deepEqual(lines.find((l) => l.name === "Burn"), { kind: "effects", name: "Burn", ek: "status" });
  assert.deepEqual(lines.find((l) => l.name === "Old Habit")?.st, ["Bleed", "Burn"], "statuses guessed from words count, built-in names included");
});
