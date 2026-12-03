// Ranged Pages: Weapon Ranges, Melee vs Ranged at the end of a clash, Partial and Full Cover, and
// Ammo. Run with `npm run test:engine`. Dice here have 1 side, so Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character, Dice, DiceKind, Inventory, InventoryItem, ItemTemplate, Page, PageType, Weapon } from "../shared/character.ts";
import { PRESET_EFFECTS, type EffectDef } from "../shared/effects.ts";
import { applyAction, validTargets, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { cleanTemplate, isAmmo, loadedAmmo, MAX_WEAPON_RANGE, pageRange, spendOne, WEAPON_RANGE, weaponRange, withWeaponRanges } from "../shared/ruleset.ts";
import { ammoSwitchedFromInventory, rangedPagesUseAmmo, type GameDoc, type TableAction, type TableState, type Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const p2: Actor = { uid: "p2", role: "player", displayName: "P2" };

let n = 0;
const die = (kind: DiceKind, fp: number, counter = false): Dice => ({ id: `d${n++}`, kind, counter, sides: 1, basePower: fp - 1 });
const page = (id: string, type: PageType, dice: Dice[], range?: number): Page => ({ id, name: id, kind: "basic", cost: 0, type, dice, effect: "", ...(range !== undefined ? { range } : {}) });

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

const item = (id: string, extra: Partial<InventoryItem> = {}): InventoryItem => ({ id, name: id, description: "", kind: "item", stacking: true, count: 1, maxStack: 20, ...extra });

/** Roland (player, always first) next to a Rat (enemy), with Roland's inventory for Ammo. */
function setup(playerPages: Page[], enemyPages: Page[] = [], opts: { ammo?: boolean; switchAmmo?: boolean; loadedAmmo?: string; items?: InventoryItem[]; library?: Record<string, ItemTemplate>; effects?: Record<string, EffectDef> } = {}) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, 2, { justice: -100, pages: enemyPages }),
    },
    log: [],
  };
  const loadout: Loadout = { pages: Object.fromEntries(playerPages.map((p) => [p.id, p])), deck: playerPages.flatMap((p) => Array(12 / playerPages.length).fill(p.id)), aux: [] };
  const sheet: { ahn: number; inventory: Inventory; loadedAmmo?: string } = { ahn: 0, inventory: { slotCount: 9, items: opts.items ?? [], trinket: null }, loadedAmmo: opts.loadedAmmo };
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? loadout : undefined),
    rangedAmmo: () => !!opts.ammo,
    effectDef: (id) => opts.effects?.[id] ?? PRESET_EFFECTS[id],
    ammoFromInventory: () => !!opts.switchAmmo,
    sheets: {
      players: () => ["p1"],
      sheet: (uid) => (uid === "p1" ? sheet : undefined),
      item: (id) => opts.library?.[id],
      save: (_uid, change) => void (change.items && (sheet.inventory.items = change.items)),
    },
  };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  return { table, act, sheet, c: () => table.combat!, hp: (id: string) => table.tokens[id].resources.hp };
}
type S = ReturnType<typeof setup>;

/** The hand is drawn at random: if no copy of the Page was drawn, take one from the draw pile so tests don't depend on the shuffle. */
function inHand(s: S, tokenId: string, pageId: string) {
  const deck = s.c().decks[tokenId];
  if (!deck.hand.some((x) => x.pageId === pageId)) {
    const i = deck.draw.findIndex((x) => x.pageId === pageId);
    if (i >= 0) deck.hand.push(...deck.draw.splice(i, 1));
  }
  return deck.hand.find((x) => x.pageId === pageId);
}

function play(s: S, pageId: string, targets: string[], extra: Partial<Extract<TableAction, { type: "slot" }>> = {}) {
  const card = inHand(s, "roland", pageId);
  assert.ok(card, `${pageId} in hand`);
  s.act({ type: "aim", source: "hand", cardId: card.id });
  s.act({ type: "slot", targets, ...extra });
}

function enemyPlay(s: S, pageId: string, targets: string[], extra: Partial<Extract<TableAction, { type: "slot" }>> = {}) {
  const card = inHand(s, "rat", pageId);
  assert.ok(card, `${pageId} in the Rat's hand`);
  s.act({ type: "aim", source: "hand", cardId: card.id }, gm);
  s.act({ type: "slot", targets, ...extra }, gm);
}

const endTurn = (s: S, who: Actor = gm) => s.act({ type: "endTurn" }, who);
const slotOf = (s: S, owner: string) => s.c().slots.find((x) => x.ownerId === owner)!;

// ---- Weapon Ranges ----

test("a Weapon's Melee and Ranged ranges: what was set (clamped), else the defaults", () => {
  assert.equal(weaponRange({}, "melee"), WEAPON_RANGE.melee);
  assert.equal(weaponRange({}, "ranged"), WEAPON_RANGE.ranged);
  assert.equal(weaponRange({ meleeRange: 2, rangedRange: 12 }, "melee"), 2);
  assert.equal(weaponRange({ meleeRange: 2, rangedRange: 12 }, "ranged"), 12);
  assert.equal(weaponRange({ rangedRange: 9999 }, "ranged"), MAX_WEAPON_RANGE);
  assert.equal(weaponRange({ meleeRange: -3 }, "melee"), 0);
  assert.equal(pageRange(page("x", "ranged", [])), WEAPON_RANGE.ranged);
  assert.equal(pageRange(page("x", "ranged", [], 9)), 9);
});

test("each Page gets its Weapon's range for its type; Armor, other types and unset ranges keep the defaults", () => {
  const bash = page("bash", "melee", []);
  const shot = page("shot", "ranged", []);
  const heal = page("heal", "instant", []);
  const gun: Weapon = { id: "gun", name: "Gun", description: "", passives: [], hands: 2, rangedRange: 10, pages: [bash, shot, heal] };
  const knife: Weapon = { id: "knife", name: "Knife", description: "", passives: [], hands: 1, meleeRange: 2, pages: [page("stab", "melee", [])] };
  const armorPage = page("guard", "melee", []);
  const c = { weapons: [gun, knife] } as Pick<Character, "weapons">;
  const out = withWeaponRanges(c, [bash, shot, heal, knife.pages[0], armorPage]);
  assert.deepEqual(
    out.map((p) => p.range),
    [undefined, 10, undefined, 2, undefined],
  );
  assert.equal(shot.range, undefined, "the sheet's own Pages are left alone");
  // A ranged weapon with Melee Pages too: both ranges.
  const both = withWeaponRanges({ weapons: [{ ...gun, meleeRange: 3 }] }, [bash, shot]);
  assert.deepEqual(both.map((p) => p.range), [3, 10]);
  // The Ranged Page also carries the Melee range, for when it's fired without Ammo.
  assert.deepEqual(both.map((p) => p.meleeRange), [undefined, 3]);
  assert.equal(out[1].meleeRange, undefined, "no Melee range set: the default applies");
});

test("targets are picked by the Page's own Weapon Range", () => {
  const s = setup([page("reach", "melee", [die("slash", 3)], 4), page("short", "melee", [die("slash", 3)])]);
  s.table.tokens.rat.x = 6; // 4 tiles away
  const roland = s.table.tokens.roland;
  assert.deepEqual(validTargets(s.table, roland, s.c().pages.reach).map((t) => t.id), ["rat"]);
  assert.deepEqual(validTargets(s.table, roland, s.c().pages.short).map((t) => t.id), []);
  play(s, "reach", ["rat"]);
  assert.equal(s.c().slots.length, 1);
});

// ---- Melee vs Ranged ----

test("Melee vs Ranged: winning melee dice recycle, and if the Ranged user is out of the Melee range its leftovers become Counter Dice", () => {
  for (const out of [false, true]) {
    const s = setup([page("swing", "melee", [die("slash", 9), die("slash", 9)])], [page("shot", "ranged", [die("pierce", 3)])]);
    endTurn(s, p1);
    enemyPlay(s, "shot", ["roland"]);
    endTurn(s);
    play(s, "swing", ["rat"]); // Clash with the Shot.
    if (out) s.table.tokens.rat.x = 6; // The Rat backs off out of melee range before it resolves.
    endTurn(s, p1);
    // Slash 9 beats Pierce 3: no damage, recycled to the bottom. Then the Shot is spent.
    assert.equal(s.hp("roland"), 30);
    if (out) {
      assert.equal(s.hp("rat"), 30, "nothing reaches the Rat");
      assert.deepEqual(s.c().counters.roland.map((x) => x.die.kind), ["slash", "slash"]);
      assert.ok(s.table.log.some((l) => /out of roland's range: roland's 2 remaining dice become Counter Dice/.test(l)));
    } else {
      assert.equal(s.hp("rat"), 30 - 9 - 9, "both leftover Slash dice hit");
      assert.equal((s.c().counters.roland ?? []).length, 0);
    }
  }
});

test("the out-of-range check uses the Melee Page's own Weapon Range", () => {
  const s = setup([page("spear", "melee", [die("slash", 9), die("slash", 9)], 5)], [page("shot", "ranged", [die("pierce", 3)])]);
  endTurn(s, p1);
  enemyPlay(s, "shot", ["roland"]);
  endTurn(s);
  play(s, "spear", ["rat"]);
  s.table.tokens.rat.x = 6; // 4 tiles: past the default melee range, inside the spear's 5.
  endTurn(s, p1);
  assert.equal(s.hp("rat"), 30 - 18);
});

// ---- Cover ----

test("only the GM marks Cover, and only on a Ranged Page", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 5)]), page("swing", "melee", [die("slash", 5)])]);
  play(s, "shot", ["rat"]);
  const id = slotOf(s, "roland").id;
  assert.throws(() => s.act({ type: "setCover", slotId: id, cover: "partial" }), /Only the GM/);
  s.act({ type: "setCover", slotId: id, cover: "partial" }, gm);
  assert.equal(slotOf(s, "roland").cover, "partial");
  s.act({ type: "setCover", slotId: id, cover: null }, gm);
  assert.equal(slotOf(s, "roland").cover, undefined);
  s.c().slots = [];
  play(s, "swing", ["rat"]);
  assert.throws(() => s.act({ type: "setCover", slotId: slotOf(s, "roland").id, cover: "partial" }, gm), /Only Ranged Pages/);
});

test("Partial Cover: the Ranged Page's dice get Final Power - 2, never below 1", () => {
  const s = setup([page("volley", "ranged", [die("pierce", 5), die("pierce", 2), die("pierce", 1)])]);
  play(s, "volley", ["rat"]);
  s.act({ type: "setCover", slotId: slotOf(s, "roland").id, cover: "partial" }, gm);
  endTurn(s, p1);
  endTurn(s);
  // 5 → 3, 2 → 1, 1 stays 1.
  assert.equal(s.hp("rat"), 30 - 3 - 1 - 1);
  assert.ok(s.table.log.some((l) => l.includes("Partial Cover: 5 → 3")));
});

test("Partial Cover in a clash weakens only the Ranged Page's dice", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 5)])], [page("bite", "melee", [die("pierce", 4)])]);
  play(s, "shot", ["rat"]);
  s.act({ type: "setCover", slotId: slotOf(s, "roland").id, cover: "partial" }, gm);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Clashes with the Shot.
  endTurn(s);
  endTurn(s, p1); // Roland's turn: Pierce 5 - 2 = 3 loses to Pierce 4.
  assert.equal(s.hp("roland"), 26);
  assert.equal(s.hp("rat"), 30);
});

test("Full Cover, hold fire: the Page is Negated; Defensive Dice become Counter Dice and its Counter Dice stay", () => {
  const s = setup([], [page("shot", "ranged", [die("pierce", 3), die("block", 4), die("evade", 2, true)])]);
  endTurn(s, p1);
  enemyPlay(s, "shot", ["roland"]);
  assert.equal(s.c().counters.rat.length, 1, "its Counter Die was stored when slotted");
  const id = slotOf(s, "rat").id;
  s.act({ type: "setCover", slotId: id, cover: "full" }, gm);
  assert.throws(() => s.act({ type: "coverChoice", slotId: id, fire: false }), /Only the Page's owner/);
  s.act({ type: "coverChoice", slotId: id, fire: false }, gm);
  assert.equal(s.c().slots.length, 0);
  assert.deepEqual(s.c().counters.rat.map((x) => x.die.kind), ["evade", "block"]);
  assert.equal(s.c().decks.rat.discard.length, 1, "the Page goes to the discard pile");
  endTurn(s);
  endTurn(s, p1);
  assert.equal(s.hp("roland"), 30, "the Pierce never fired");
});

test("Full Cover, fire now: the attack resolves at once, out of turn, without the Cover penalty", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 5)])]);
  play(s, "shot", ["rat"]);
  endTurn(s, p1); // The Rat's turn.
  const id = slotOf(s, "roland").id;
  s.act({ type: "setCover", slotId: id, cover: "full" }, gm);
  assert.throws(() => s.act({ type: "coverChoice", slotId: id, fire: true }, p2), /Only the Page's owner/);
  s.act({ type: "coverChoice", slotId: id, fire: true });
  assert.equal(s.hp("rat"), 25);
  assert.equal(s.c().slots.length, 0);
  assert.throws(() => s.act({ type: "coverChoice", slotId: id, fire: true }), /no longer slotted/);
});

test("Full Cover, fire now in a clash: both Pages resolve right away", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 6)])], [page("bite", "melee", [die("pierce", 3)])]);
  play(s, "shot", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Clash.
  s.act({ type: "setCover", slotId: slotOf(s, "roland").id, cover: "full" }, gm);
  s.act({ type: "coverChoice", slotId: slotOf(s, "roland").id, fire: true });
  assert.equal(s.hp("rat"), 24);
  assert.equal(s.c().slots.length, 0);
});

test("Full Cover with no answer: the Page holds fire when it would resolve, and the Page it clashed with goes One-Sided", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 6), die("block", 3)])], [page("bite", "melee", [die("pierce", 3)])]);
  play(s, "shot", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Clash.
  s.act({ type: "setCover", slotId: slotOf(s, "roland").id, cover: "full" }, gm);
  endTurn(s); // Roland's turn: the Shot holds fire; the Bite now waits for the Rat's turn.
  assert.equal(s.hp("rat"), 30);
  assert.ok(s.table.log.some((l) => l.includes("roland holds fire")));
  assert.equal(slotOf(s, "rat").clashWith, undefined);
  assert.ok(s.table.log.some((l) => l.includes("1 Defensive Die becomes a Counter Die")));
  // Counter Dice made at his own Resolve phase are gone at the end of that Upkeep, like any leftovers.
  assert.equal((s.c().counters.roland ?? []).length, 0);
  endTurn(s, p1); // The Rat's Bite hits One-Sided.
  assert.equal(s.hp("roland"), 27);
});

test("the Page it clashed with resolving first also makes a Full Cover Page hold fire", () => {
  const s = setup([page("bite", "melee", [die("pierce", 3)])], [page("shot", "ranged", [die("pierce", 6)])]);
  endTurn(s, p1);
  enemyPlay(s, "shot", ["roland"]);
  endTurn(s);
  play(s, "bite", ["rat"]); // Clash with the Shot.
  s.act({ type: "setCover", slotId: slotOf(s, "rat").id, cover: "full" }, gm);
  endTurn(s, p1); // The Rat's turn: its Shot is still waiting on an answer, so it holds fire.
  assert.equal(s.hp("roland"), 30);
  assert.equal(s.c().slots.length, 1, "Roland's Bite waits for his turn");
});

// ---- Ammo ----

test("Ranged Pages use Ammo is off unless the GM turns it on", () => {
  const game = (settings?: GameDoc["settings"]) => ({ name: "g", gmId: "gm", members: {}, settings }) as unknown as GameDoc;
  assert.equal(rangedPagesUseAmmo(undefined), false);
  assert.equal(rangedPagesUseAmmo(game()), false);
  assert.equal(rangedPagesUseAmmo(game({ rangedAmmo: false })), false);
  assert.equal(rangedPagesUseAmmo(game({ rangedAmmo: true })), true);
});

test("with the setting off, Ranged Pages fire with no Ammo and spend none", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], { items: [item("bullets", { ammo: true, count: 3 })] });
  play(s, "shot", ["rat"]);
  assert.equal(s.c().slots.length, 1);
  assert.equal(s.sheet.inventory.items[0].count, 3);
  assert.equal(slotOf(s, "roland").ammo, undefined);
});

/** Ends Roland's turn and the Rat's, so Roland's slotted Pages resolve at the start of the next round. */
const resolveRound = (s: S) => {
  endTurn(s, p1);
  endTurn(s);
};

test("with the setting on, a Ranged Page loads the Ammo the player picks and spends it when it resolves", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)]), page("swing", "melee", [die("slash", 3)])], [], {
    ammo: true,
    items: [item("rope"), item("bullets", { ammo: true, count: 3 }), item("slugs", { ammo: true, count: 1 })],
  });
  assert.throws(() => play(s, "shot", ["rat"], { ammo: "rope" }), /isn't in the inventory/);
  play(s, "shot", ["rat"], { ammo: "slugs" });
  assert.equal(slotOf(s, "roland").ammo, "slugs");
  assert.equal(slotOf(s, "roland").ammoId, "slugs");
  assert.ok(s.table.log.some((l) => l.includes("loads slugs (the last one)")));
  assert.equal(s.sheet.inventory.items.length, 3, "nothing is spent while it's only slotted");
  resolveRound(s);
  assert.deepEqual(s.sheet.inventory.items.map((i) => `${i.id}:${i.count}`), ["rope:1", "bullets:3"], "fired: the last slug leaves its Slot");
  assert.ok(s.table.log.some((l) => l.includes("roland fires slugs (the last one)")));
  // Melee Pages need none.
  play(s, "swing", ["rat"]);
  resolveRound(s);
  assert.equal(s.sheet.inventory.items.length, 2);
});

test("an inventory item counts as Ammo when the GM marks its library item as Ammo; the GM's slot uses the first", () => {
  const library: Record<string, ItemTemplate> = { lib: { name: "Arrows", description: "", kind: "item", stacking: true, maxStack: 20, ammo: true } };
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], { ammo: true, items: [item("a1", { templateId: "lib", name: "old name", count: 2 })], library });
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "shot")!;
  s.act({ type: "aim", source: "hand", cardId: card.id }, gm);
  s.act({ type: "slot", targets: ["rat"] }, gm);
  assert.equal(slotOf(s, "roland").ammo, "Arrows");
  resolveRound(s);
  assert.equal(s.sheet.inventory.items[0].count, 1);
});

test("Ammo helpers and the item library keep the Ammo mark only on Items", () => {
  assert.equal(isAmmo(item("x", { ammo: true })), true);
  assert.equal(isAmmo(item("x", { ammo: true, count: 0 })), false);
  assert.equal(isAmmo(item("x")), false);
  assert.equal(isAmmo(item("x", { ammo: true, kind: "trinket" })), false);
  assert.deepEqual(spendOne([item("a", { count: 2 }), item("b")], "a").map((i) => i.count), [1, 1]);
  assert.deepEqual(spendOne([item("a"), item("b")], "a").map((i) => i.id), ["b"]);
  assert.equal(cleanTemplate({ name: "Bolts", kind: "item", ammo: true })?.ammo, true);
  assert.equal(cleanTemplate({ name: "Charm", kind: "trinket", ammo: true })?.ammo, undefined);
  assert.equal(cleanTemplate({ name: "Rock", kind: "item" })?.ammo, undefined);
});

// ---- Switching Ammo from the inventory ----

test("Switch Ammo from the inventory is off unless the GM turns it on, and needs Ranged Pages use Ammo", () => {
  const game = (settings?: GameDoc["settings"]) => ({ name: "g", gmId: "gm", members: {}, settings }) as unknown as GameDoc;
  assert.equal(ammoSwitchedFromInventory(undefined), false);
  assert.equal(ammoSwitchedFromInventory(game()), false);
  assert.equal(ammoSwitchedFromInventory(game({ rangedAmmo: true })), false);
  assert.equal(ammoSwitchedFromInventory(game({ rangedAmmo: true, ammoFromInventory: false })), false);
  assert.equal(ammoSwitchedFromInventory(game({ ammoFromInventory: true })), false, "no Ammo to switch while Ranged Pages need none");
  assert.equal(ammoSwitchedFromInventory(game({ rangedAmmo: true, ammoFromInventory: true })), true);
});

test("the loaded Ammo is the stack the player switched to, else their first Ammo", () => {
  const items = [item("rope"), item("bullets", { ammo: true, count: 3 }), item("slugs", { ammo: true, count: 2 })];
  assert.equal(loadedAmmo(items, undefined)?.id, "bullets");
  assert.equal(loadedAmmo(items, "slugs")?.id, "slugs");
  assert.equal(loadedAmmo(items, "rope")?.id, "bullets", "only Ammo can be loaded");
  assert.equal(loadedAmmo(items, "gone")?.id, "bullets", "a used-up stack falls back to the first Ammo");
  assert.equal(loadedAmmo([item("rope")], "rope"), undefined);
});

test("with the setting on, a Ranged Page fires the Ammo the player switched to without picking", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], {
    ammo: true,
    switchAmmo: true,
    loadedAmmo: "slugs",
    items: [item("bullets", { ammo: true, count: 3 }), item("slugs", { ammo: true, count: 2 })],
  });
  play(s, "shot", ["rat"]);
  assert.equal(slotOf(s, "roland").ammo, "slugs");
  resolveRound(s);
  assert.deepEqual(s.sheet.inventory.items.map((i) => `${i.id}:${i.count}`), ["bullets:3", "slugs:1"]);
});

test("once the switched-to Ammo runs out, Ranged Pages fire the first Ammo left", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], {
    ammo: true,
    switchAmmo: true,
    loadedAmmo: "slugs",
    items: [item("bullets", { ammo: true, count: 3 }), item("slugs", { ammo: true, count: 1 })],
  });
  play(s, "shot", ["rat"]);
  assert.equal(slotOf(s, "roland").ammo, "slugs");
  resolveRound(s);
  play(s, "shot", ["rat"]);
  assert.equal(slotOf(s, "roland").ammo, "bullets");
  resolveRound(s);
  assert.deepEqual(s.sheet.inventory.items.map((i) => `${i.id}:${i.count}`), ["bullets:2"]);
});

test("with the setting off, a switched-to Ammo is ignored: an unpicked shot uses the first, as before", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], {
    ammo: true,
    loadedAmmo: "slugs",
    items: [item("bullets", { ammo: true, count: 3 }), item("slugs", { ammo: true, count: 2 })],
  });
  play(s, "shot", ["rat"]);
  assert.equal(slotOf(s, "roland").ammo, "bullets");
});

test("an Ammo picked for one shot still wins over the switched-to Ammo", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], {
    ammo: true,
    switchAmmo: true,
    loadedAmmo: "slugs",
    items: [item("bullets", { ammo: true, count: 3 }), item("slugs", { ammo: true, count: 2 })],
  });
  play(s, "shot", ["rat"], { ammo: "bullets" });
  assert.equal(slotOf(s, "roland").ammo, "bullets");
});

// ---- No Ammo ----

const d6 = (kind: DiceKind): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 6, basePower: 0 });

test("with no Ammo, a Ranged Page is used as a Melee Page and every die rolls with disadvantage", () => {
  const s = setup([page("shot", "ranged", [d6("pierce"), d6("pierce")])], [], { ammo: true, items: [item("rope")] });
  play(s, "shot", ["rat"]);
  const slot = slotOf(s, "roland");
  const used = s.c().pages[slot.pageId];
  assert.equal(used.type, "melee");
  assert.equal(used.noAmmo, true);
  assert.equal(used.range, WEAPON_RANGE.melee);
  assert.equal(s.c().pages.shot.type, "ranged", "the Page itself is unchanged");
  assert.equal(slot.ammo, undefined);
  assert.deepEqual(s.sheet.inventory.items.map((i) => i.id), ["rope"], "nothing is spent");
  assert.ok(s.table.log.some((l) => l.includes("roland has no Ammo: shot is used as a Melee Page")));
  endTurn(s, p1);
  endTurn(s);
  assert.equal(s.table.log.filter((l) => l.includes("roland rolls with disadvantage")).length, 2, "both dice");
  assert.ok(s.hp("rat") < 30);
  assert.equal(s.c().decks.roland.discard.at(-1)?.pageId, "shot", "the card goes to the discard pile as itself");
});

test("with no Ammo, the Page reaches only its Weapon's Melee range", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], { ammo: true });
  s.table.tokens.rat.x = 6; // 4 tiles: in Ranged range, out of Melee range.
  assert.throws(() => play(s, "shot", ["rat"]), /out of range/);
  assert.equal(s.table.tokens.roland.resources.light, 5, "nothing was paid");
  const far = setup([{ ...page("shot", "ranged", [die("pierce", 3)]), meleeRange: 4 }], [], { ammo: true });
  far.table.tokens.rat.x = 6;
  play(far, "shot", ["rat"]);
  assert.equal(far.c().pages[slotOf(far, "roland").pageId].range, 4);
});

test("with Ammo, or with the setting off, nothing rolls with disadvantage", () => {
  for (const opts of [{ ammo: true, items: [item("bullets", { ammo: true })] }, { ammo: false }]) {
    const s = setup([page("shot", "ranged", [d6("pierce")])], [], opts);
    play(s, "shot", ["rat"]);
    assert.equal(s.c().pages[slotOf(s, "roland").pageId].type, "ranged");
    endTurn(s, p1);
    endTurn(s);
    assert.ok(!s.table.log.some((l) => l.includes("disadvantage")));
  }
});

test("Ranged escape: a Ranged Page with only Defensive Dice left, out of the Melee range, turns the Melee Page's Offensive Dice into Counter Dice", () => {
  const s = setup([page("combo", "melee", [die("slash", 9), die("blunt", 9), die("block", 2)])], [page("shot", "ranged", [die("pierce", 1), die("evade", 20)])]);
  endTurn(s, p1);
  enemyPlay(s, "shot", ["roland"]);
  endTurn(s);
  play(s, "combo", ["rat"]); // Clash with the Shot.
  s.table.tokens.rat.x = 6; // Out of melee range before it resolves.
  endTurn(s, p1);
  // Slash 9 beats Pierce 1 and goes to the bottom; the Shot has only its Evade left, so Roland's Offensive Dice become Counter Dice.
  assert.ok(s.table.log.some((l) => l.includes("rat is out of melee range: roland's Offensive Dice become Counter Dice.")));
  assert.equal(s.hp("rat"), 30);
  assert.deepEqual(s.c().counters.roland.map((x) => x.die.kind).sort(), ["blunt", "slash"]);
});

test("Counter Dice aren't rolled against a Mass Attack, and they're kept", () => {
  const s = setup([page("brace", "melee", [die("evade", 9, true)])], [page("sweep", "massIndividual", [die("slash", 4)])]);
  endTurn(s, p1);
  enemyPlay(s, "sweep", ["roland"]);
  endTurn(s);
  play(s, "brace", ["rat"]); // Clashes with the Sweep (it can't go Unopposed: the Sweep is aimed at Roland) and stores a Counter Evade 9 on Roland.
  assert.equal(s.c().counters.roland.length, 1);
  endTurn(s, p1);
  // The Sweep resolves: the Counter Evade doesn't answer it, so the Slash 4 lands.
  assert.equal(s.hp("roland"), 26);
  assert.equal(s.c().counters.roland.length, 1, "the Counter Die is kept");
});

// ---- Ammo spent on firing, and Ammo effects ----

test("Ammo loaded in a slotted Page can't be loaded twice: the next shot takes another stack, or has none", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], { ammo: true, items: [item("slugs", { ammo: true, count: 1 }), item("bullets", { ammo: true, count: 1 })] });
  s.c().order.find((x) => x.tokenId === "roland")!.dice = 3;
  play(s, "shot", ["rat"], { ammo: "slugs" });
  assert.throws(() => play(s, "shot", ["rat"], { ammo: "slugs" }), /already loaded/);
  play(s, "shot", ["rat"]);
  assert.equal(s.c().slots.at(-1)!.ammoId, "bullets", "an unpicked shot takes Ammo that's still free");
  play(s, "shot", ["rat"]);
  assert.equal(s.c().pages[s.c().slots.at(-1)!.pageId].noAmmo, true, "none left to load: used as a Melee Page");
  assert.equal(s.sheet.inventory.items.length, 2, "nothing spent yet");
});

test("a Ranged Page that never fires spends no Ammo (Full Cover, hold fire)", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], { ammo: true, items: [item("bullets", { ammo: true, count: 2 })] });
  play(s, "shot", ["rat"]);
  s.act({ type: "setCover", slotId: slotOf(s, "roland").id, cover: "full" }, gm);
  s.act({ type: "coverChoice", slotId: slotOf(s, "roland").id, fire: false });
  resolveRound(s);
  assert.equal(s.sheet.inventory.items[0].count, 2);
});

test("in a Clash, the Ranged Page's Ammo is spent once", () => {
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [page("bite", "melee", [die("pierce", 2)])], { ammo: true, items: [item("bullets", { ammo: true, count: 3 })] });
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  play(s, "shot", ["rat"]);
  assert.ok(slotOf(s, "roland").clashWith, "a Clash");
  endTurn(s, p1);
  endTurn(s);
  assert.equal(s.sheet.inventory.items[0].count, 2);
  assert.equal(s.table.log.filter((l) => l.includes("roland fires bullets")).length, 1);
});

test("Ammo with automated effects: each Offensive die of the shot carries them, the Page itself is unchanged", () => {
  const library: Record<string, ItemTemplate> = { inc: cleanTemplate({ name: "Incendiary", kind: "item", stacking: true, maxStack: 20, ammo: true, effectIds: ["burnOnHit"] })! };
  const s = setup([page("shot", "ranged", [die("pierce", 3), die("evade", 2)])], [], { ammo: true, items: [item("i1", { templateId: "inc", count: 2 })], library });
  play(s, "shot", ["rat"]);
  const used = s.c().pages[slotOf(s, "roland").pageId];
  assert.notEqual(used.id, "shot");
  assert.deepEqual(used.dice[0].effectIds, ["burnOnHit"]);
  assert.equal(used.dice[1].effectIds, undefined, "Defensive dice don't");
  assert.equal(s.c().pages.shot.dice[0].effectIds, undefined);
});

test("an Ammo's Dice effect works on the shot: Burn on hit", () => {
  const burnOnHit: EffectDef = { name: "Burn on hit", kind: "die", decay: "none", rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "give", effectId: "preset:burn", target: { who: "them" }, amount: { kind: "number", n: 2 } }] }] };
  const library: Record<string, ItemTemplate> = { inc: cleanTemplate({ name: "Incendiary", kind: "item", stacking: true, maxStack: 20, ammo: true, effectIds: ["burnOnHit"] })! };
  const s = setup([page("shot", "ranged", [die("pierce", 3)])], [], { ammo: true, items: [item("i1", { templateId: "inc", count: 2 })], library, effects: { burnOnHit } });
  play(s, "shot", ["rat"]);
  resolveRound(s);
  assert.ok((s.table.tokens.rat.effects ?? []).some((e) => e.defId === "preset:burn" && e.count >= 1), "the Rat burns");
  assert.equal(s.sheet.inventory.items[0].count, 1);
});
