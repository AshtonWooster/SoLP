// Imports that reuse what a game has already (shared/dedupe.ts, shared/packages.ts matchPackage):
// the content fingerprint, the origin record, required listings' external pointers.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEffect, type EffectDef } from "../shared/effects.ts";
import { cleanLedger, fingerprints, hashBytes, hashString, type Ledger } from "../shared/dedupe.ts";
import { equipmentToLibrary, type LibraryEquipment } from "../shared/equipmentLibrary.ts";
import { countsLine, matchPackage, planImport, upgradePackage, type GameAssets, type ImportPlan, type SolpPackage } from "../shared/packages.ts";
import { blankWeapon } from "../shared/ruleset.ts";

let n = 0;
const opts = { newId: () => `new${String(++n).padStart(20, "0")}`, now: 5, by: "gm" };
// Ids as games make them: long and random, so they work as origin keys.
const BLEED = "bleedStatus000000000001";
const RENDING = "rendingPassive000000001";
const SWORD = "swordWeapon000000000001";
const AXE = "axeWeapon00000000000001";

const bleed = (decay: "halfAtTurnEnd" | "none" = "halfAtTurnEnd"): EffectDef => cleanEffect({ name: "Bleed", kind: "status", decay, rules: [] });
const rending = (): EffectDef =>
  cleanEffect({ name: "Rending", kind: "passive", rules: [{ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: BLEED }] }] });
const weapon = (name: string): LibraryEquipment =>
  equipmentToLibrary({ ...blankWeapon(), name, passives: [{ id: "ps1", name: "Rending", cost: 1, description: "", effectId: RENDING }] }, 1);
const pkg = (contents: SolpPackage["contents"], extra: Partial<SolpPackage> = {}): SolpPackage => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents, ...extra });

/** Applies an import plan to a game's assets, as the add function does. */
function applyTo(game: GameAssets, plan: ImportPlan): GameAssets {
  const out = structuredClone(game);
  for (const w of plan.writes) ((out[w.kind as keyof GameAssets] ??= {}) as Record<string, unknown>)[w.id] = w.doc;
  return out;
}
const passiveOf = (game: GameAssets, id: string) => (game.equipment![id] as unknown as { passives: { effectId: string }[] }).passives[0].effectId;

test("two weapon listings sharing a Passive bring it in once, and the second weapon uses the game's copy", () => {
  const swordPkg = pkg({ equipment: { [SWORD]: weapon("Sword") }, effects: { [RENDING]: rending(), [BLEED]: bleed() } });
  const axePkg = pkg({ equipment: { [AXE]: weapon("Axe") }, effects: { [RENDING]: rending(), [BLEED]: bleed() } });
  const first = planImport(swordPkg, {}, {}, opts);
  let game = applyTo({}, first);
  const second = planImport(axePkg, game, {}, opts);
  assert.deepEqual(second.counts, { added: 1, replaced: 0, skipped: 0, reused: 2 });
  game = applyTo(game, second);
  assert.equal(Object.keys(game.effects!).length, 2, "one Rending, one Bleed");
  const axeId = second.ids[AXE];
  assert.equal(passiveOf(game, axeId), first.ids[RENDING], "the Axe points at the Rending already there");
  assert.equal(countsLine(second.counts), "added 1, 2 already in the game");
});

test("without any record, a Passive matches only when what it points at matches too", () => {
  const game = applyTo({}, planImport(pkg({ effects: { [RENDING]: rending(), [BLEED]: bleed() } }), {}, {}, opts));
  // The same Rending, but its Bleed never fades: neither is the game's.
  const other = pkg({ effects: { [RENDING]: rending(), [BLEED]: bleed("none") } });
  const m = matchPackage(other, game);
  assert.deepEqual(m.reused, []);
  assert.deepEqual(m.clashes.map((c) => [c.name, c.suggest]).sort(), [["Bleed", "both"], ["Rending", "both"]]);
  // Fingerprints leave out what changes between copies: credit, timestamps, owners, inner ids.
  const a = fingerprints({ effects: { x: { ...bleed(), credit: "From the Workshop, by Ada", updatedAt: 9, createdBy: "u1" } } });
  const b = fingerprints({ effects: { y: bleed() } });
  assert.equal(a.get("x"), b.get("y"));
  assert.notEqual(hashString("a"), hashString("b"));
  assert.equal(hashBytes(new Uint8Array([1, 2, 3])), hashBytes(new Uint8Array([1, 2, 3])));
});

test("the origin record: an edited copy is kept quietly; a creator's change asks, suggesting Update only when re-adding its own listing", () => {
  const v1 = pkg({ effects: { [RENDING]: rending(), [BLEED]: bleed() } });
  const first = planImport(v1, {}, {}, { ...opts, listing: "listingA" });
  let game = applyTo({}, first);
  const ledger: Ledger = first.origins;
  assert.deepEqual(Object.keys(ledger).sort(), [BLEED, RENDING].sort());
  assert.equal(ledger[BLEED].listing, "listingA");
  assert.equal(ledger[BLEED].id, first.ids[BLEED]);
  // The GM edits their Bleed: adding the same version again keeps their edit, without a question.
  const mine = first.ids[BLEED];
  game.effects![mine] = { ...game.effects![mine], note: "Our table's Bleed" } as EffectDef;
  const again = matchPackage(v1, game, { ledger, listing: "listingA" });
  assert.deepEqual(again.clashes, []);
  assert.equal(again.reused.length, 2);
  // The creator changes Bleed in version 2: re-adding listing A suggests Update.
  const v2 = pkg({ effects: { [RENDING]: rending(), [BLEED]: { ...bleed(), maxStacks: 5 } } });
  const update = matchPackage(v2, game, { ledger, listing: "listingA" });
  assert.deepEqual(update.clashes.map((c) => [c.name, c.reason, c.suggest, c.existingId]), [["Bleed", "update", "replace", mine]]);
  // Another listing bundling that newer Bleed suggests keeping yours.
  const viaB = matchPackage(v2, game, { ledger, listing: "listingB" });
  assert.equal(viaB.clashes[0].suggest, "skip");
  const plan = planImport(v2, game, {}, { ...opts, ledger, listing: "listingB" });
  assert.deepEqual(plan.counts, { added: 0, replaced: 0, skipped: 1, reused: 1 });
  // Use yours is remembered: the record takes the new fingerprint, still from listing A.
  assert.equal(plan.origins[BLEED].id, mine);
  assert.equal(plan.origins[BLEED].listing, "listingA");
  assert.notEqual(plan.origins[BLEED].hash, ledger[BLEED].hash);
  game = applyTo(game, planImport(v2, game, { [BLEED]: "replace" }, { ...opts, ledger, listing: "listingA" }));
  assert.equal(game.effects![mine].maxStacks, 5, "Update writes over the same copy, so everything using it follows");
});

test("two copies of one thing inside a package are written once", () => {
  const twin = "bleedStatus000000000002";
  const plan = planImport(pkg({ effects: { [BLEED]: bleed(), [twin]: bleed() } }), {}, {}, opts);
  assert.equal(plan.writes.length, 1);
  assert.equal(plan.ids[twin], plan.ids[BLEED]);
  assert.equal(plan.counts.reused, 1);
});

test("a listing that requires another points at what that one brought, through the origin record", () => {
  const ledger: Ledger = { [RENDING]: { id: "gameRending", hash: "h", listing: "pack" } };
  const game: GameAssets = { effects: { gameRending: rending() } };
  const axe = pkg({ equipment: { [AXE]: weapon("Axe") } }, { requires: ["pack"], external: { [RENDING]: RENDING } });
  const plan = planImport(axe, game, {}, { ...opts, ledger, listing: "axes" });
  assert.deepEqual(plan.missing, []);
  const w = plan.writes.find((x) => x.kind === "equipment")!;
  assert.equal((w.doc as unknown as { passives: { effectId: string }[] }).passives[0].effectId, "gameRending");
  // Without the required listing's things, what's missing is reported.
  assert.deepEqual(planImport(axe, {}, {}, { ...opts, listing: "axes" }).missing, [RENDING]);
});

test("packages keep their origins, required listings and external pointers; anything malformed is dropped", () => {
  const raw = { format: "solp-package", version: 1, name: "Axes", createdAt: 1, contents: {}, origins: { a: RENDING, b: "short", c: 5 }, requires: ["pack", "bad id!", "pack"], external: { x: BLEED } };
  const up = upgradePackage(raw);
  assert.deepEqual(up.origins, { a: RENDING });
  assert.deepEqual(up.requires, ["pack"]);
  assert.deepEqual(up.external, { x: BLEED });
  // External pointers without a required listing mean nothing.
  assert.equal(upgradePackage({ ...raw, requires: [] }).external, undefined);
  // An old package has none, and imports as before.
  const old = upgradePackage({ format: "solp-package", version: 1, name: "Old", createdAt: 1, contents: { effects: { e1: bleed() } } });
  assert.deepEqual([old.origins, old.requires, old.external], [undefined, undefined, undefined]);
  const plan = planImport(old, {}, {}, opts);
  assert.equal(plan.counts.added, 1);
  assert.deepEqual(plan.origins, {}, "short ids aren't origin keys");
  // The record read back leaves out anything malformed.
  assert.deepEqual(cleanLedger({ [BLEED]: { id: "x", hash: "h" }, short: { id: "y", hash: "h" }, [RENDING]: { id: 3 } }), { [BLEED]: { id: "x", hash: "h" } });
});

test("something the GM made that matches comes from no listing, so publishing it later doesn't ask to require one", () => {
  const game = applyTo({}, planImport(pkg({ effects: { mine00000000000000001: bleed() } }), {}, {}, opts));
  const plan = planImport(pkg({ effects: { [BLEED]: bleed() } }), game, {}, { ...opts, listing: "pack" });
  assert.equal(plan.counts.reused, 1);
  assert.equal(plan.origins[BLEED].listing, undefined);
});
