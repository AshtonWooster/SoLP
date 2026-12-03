// The GM's item library and inventories. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, ItemTemplate, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { PRESET_EFFECTS, type EffectDef } from "../shared/effects.ts";
import type { TableState, Token } from "../shared/types.ts";
import { addFromLibrary, auxiliaryDeck, blankCharacter, blankTemplate, cleanTemplate, equipTrinket, inventoryChecks, linkedEffects, linkInventory, linkItem, splitTrinkets, trinketIn } from "../shared/ruleset.ts";

const potion: ItemTemplate = { ...blankTemplate("item"), name: "Potion", stacking: true, maxStack: 3 };
const sword: ItemTemplate = { ...blankTemplate("item"), name: "Old Sword" };
const inv = (slotCount = 2): Inventory => ({ slotCount, items: [], trinket: null });

const add = (i: Inventory, id: string, t: ItemTemplate) => {
  const r = addFromLibrary(i, id, t);
  if ("error" in r) throw new Error(r.error);
  return { ...i, items: r.items };
};

test("adding stacking items fills a stack up to its max, then starts a new Slot", () => {
  let i = inv(3);
  for (let n = 0; n < 4; n++) i = add(i, "potion", potion);
  assert.deepEqual(i.items.map((x) => x.count), [3, 1]);
  assert.ok(i.items.every((x) => x.templateId === "potion"));
});

test("non-stacking items take a Slot each; a full inventory refuses", () => {
  let i = add(add(inv(2), "sword", sword), "sword", sword);
  assert.equal(i.items.length, 2);
  const r = addFromLibrary(i, "sword", sword);
  assert.ok("error" in r && /2 Slots are full/.test(r.error));
  // A full inventory still takes more on a stack with room.
  i = { ...inv(1), items: add(inv(1), "potion", potion).items };
  assert.equal(add(i, "potion", potion).items[0].count, 2);
});

test("inventory items follow the GM's edits to the library, keeping their own count", () => {
  let i = add(inv(3), "potion", potion);
  i = add(i, "potion", potion);
  const c = { ...blankCharacter("p1", "Roland"), inventory: i };
  const edited = { ...potion, name: "Greater Potion", description: "Heals 5", maxStack: 1 };
  const linked = linkInventory(c, { potion: edited }).inventory.items[0];
  assert.equal(linked.name, "Greater Potion");
  assert.equal(linked.description, "Heals 5");
  assert.equal(linked.count, 1, "count clamped to the new max");
  // A deleted library item keeps its last copy.
  assert.equal(linkItem(c.inventory.items[0], {}).name, "Potion");
});

test("a Usable item is a Page with dice in the Auxiliary Deck, one copy per item in the stack", () => {
  const grenade = cleanTemplate({ name: "Grenade", kind: "tool", stacking: true, maxStack: 5, page: { cost: 1, dice: [{ kind: "blunt", sides: 6, basePower: 1 }] } })!;
  let i = add(inv(3), "grenade", grenade);
  i = add(i, "grenade", grenade);
  const c = linkInventory({ ...blankCharacter("p1", "Roland"), inventory: i }, { grenade });
  const aux = auxiliaryDeck(c);
  assert.equal(aux.length, 1);
  assert.equal(aux[0].copies, 2);
  assert.equal(aux[0].page.name, "Grenade");
  assert.equal(aux[0].page.dice[0].kind, "blunt");
});

test("imported items are cleaned: unknown fields dropped, bad values fixed, only http(s) art", () => {
  const t = cleanTemplate({ name: "x".repeat(500), kind: "weird", maxStack: -3, stacking: true, image: "javascript:alert(1)", evil: true })!;
  assert.equal(t.name.length, 120);
  assert.equal(t.kind, "item");
  assert.equal(t.maxStack, 1);
  assert.equal(t.image, undefined);
  assert.equal((t as Record<string, unknown>).evil, undefined);
  assert.equal(cleanTemplate("nope"), null);
});

test("a Usable item's dice keep their slotted Dice effects, like a Combat Page's: up to three ids", () => {
  const t = cleanTemplate({
    name: "Flare",
    kind: "tool",
    page: {
      dice: [
        { kind: "slash", sides: 4, basePower: 0, effectIds: ["searing"] },
        { kind: "blunt", sides: 4, basePower: 0, effectIds: ["a", "a", "b", 7, "", "c", "d"] },
        { kind: "evade", sides: 4, basePower: 0, effectIds: "nope" },
        { kind: "block", sides: 4, basePower: 0, effectIds: [] },
      ],
    },
  })!;
  const dice = t.page!.dice;
  assert.deepEqual(dice[0].effectIds, ["searing"]);
  assert.deepEqual(dice[1].effectIds, ["a", "b", "c"], "deduped, junk dropped, three at most");
  assert.equal("effectIds" in dice[2], false);
  assert.equal("effectIds" in dice[3], false, "an empty list isn't saved");
  // Items made before this keep their dice as they were.
  const old = cleanTemplate({ name: "Grenade", kind: "tool", page: { dice: [{ id: "g1", kind: "blunt", sides: 6, basePower: 1, effect: "On Hit: 1 Burn" }] } })!;
  assert.deepEqual(old.page!.dice[0], { id: "g1", kind: "blunt", counter: false, sides: 6, basePower: 1, effect: "On Hit: 1 Burn" });
});

test("a Dice effect on a Usable item's die runs when the item's Page is used in combat", () => {
  const searing: EffectDef = {
    name: "Searing",
    kind: "die",
    decay: "none",
    rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: "preset:burn" }] }],
  };
  const flare = cleanTemplate({ name: "Flare", kind: "tool", page: { type: "instant", cost: 0, dice: [{ kind: "blunt", sides: 1, basePower: 4, effectIds: ["searing"] }] } })!;
  const c = linkInventory({ ...blankCharacter("p1", "Roland"), inventory: add(inv(2), "flare", flare) }, { flare });
  const aux = auxiliaryDeck(c);
  const token = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
    id, name: id, side, x, y: 2, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  });
  const bite: Page = { id: "bite", name: "Bite", kind: "basic", cost: 0, type: "melee", dice: [{ id: "b1", kind: "pierce", counter: false, sides: 1, basePower: 0 }], effect: "" };
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: { roland: token("roland", "player", 2, { ownerId: "p1", justice: 100 }), rat: token("rat", "enemy", 3, { justice: -100, pages: [bite] }) },
    log: [],
  };
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? { pages: Object.fromEntries(aux.map((x) => [x.page.id, x.page])), deck: [], aux: aux.map((x) => ({ pageId: x.page.id, itemId: x.item.id })) } : undefined),
    effectDef: (id) => ({ ...PRESET_EFFECTS, searing })[id],
  };
  const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
  const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
  applyAction(table, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
  const card = table.combat!.decks.roland.aux[0];
  applyAction(table, { type: "aim", source: "aux", cardId: card.id }, p1, ctx);
  applyAction(table, { type: "slot", targets: ["rat"] }, p1, ctx);
  assert.equal(table.tokens.rat.resources.hp, 25, "the Flare hits for 5");
  assert.equal(table.tokens.rat.effects?.find((e) => e.defId === "preset:burn")?.count, 2, "its die's Searing gives 2 Burn");
});

// ---- Trinkets: they never stack, and carry automated effects (no dice) ----

const charm: ItemTemplate = cleanTemplate({ name: "Lucky Charm", kind: "trinket", stacking: true, maxStack: 5, effectIds: ["sharp", "sharp", "", 7, "tough", "x", "y"] })!;

test("a Trinket never stacks: cleaning drops stacking, and each one added takes its own Slot", () => {
  assert.equal(charm.stacking, false);
  assert.equal(charm.maxStack, 1);
  // An old library entry saved as stacking still adds one per Slot.
  const old: ItemTemplate = { ...blankTemplate("trinket"), name: "Old Charm", stacking: true, maxStack: 5 };
  const i = add(add(inv(3), "old", old), "old", old);
  assert.deepEqual(i.items.map((x) => [x.count, x.stacking]), [[1, false], [1, false]]);
});

test("a Trinket keeps up to three automated effects, without repeats; other kinds keep none", () => {
  assert.deepEqual(charm.effectIds, ["sharp", "tough", "x"]);
  assert.equal(cleanTemplate({ name: "Rock", kind: "item", effectIds: ["sharp"] })!.effectIds, undefined);
  assert.equal(cleanTemplate({ name: "Plain", kind: "trinket", effectIds: [] })!.effectIds, undefined);
});

test("an old Trinket stack keeps its count when linked (nothing vanishes), shown as not stacking", () => {
  const saved = { ...add(inv(3), "charm", charm).items[0], count: 3, stacking: true, maxStack: 5 };
  const linked = linkItem(saved, { charm });
  assert.equal(linked.count, 3);
  assert.equal(linked.stacking, false);
  assert.deepEqual(linked.effectIds, ["sharp", "tough", "x"]);
  // It isn't flagged as an over-full stack on the sheet.
  const c = linkInventory({ ...blankCharacter("p1", "Roland"), inventory: { slotCount: 3, items: [saved], trinket: null } }, { charm });
  assert.ok(inventoryChecks(c).every((x) => x.ok));
});

test("splitting an old Trinket stack puts one in each free Slot; the rest wait for room", () => {
  const potionStack = { ...add(inv(9), "potion", potion).items[0], count: 2 };
  const stack = { ...add(inv(9), "charm", charm).items[0], count: 4, stacking: true, maxStack: 5 };
  const out = splitTrinkets({ slotCount: 4, items: [potionStack, stack], trinket: null });
  assert.deepEqual(out.items.map((x) => [x.templateId, x.count]), [["potion", 2], ["charm", 2], ["charm", 1], ["charm", 1]]);
  assert.equal(new Set(out.items.map((x) => x.id)).size, 4, "each split Trinket gets its own id");
  assert.ok(out.items.filter((x) => x.templateId === "charm").every((x) => !x.stacking && x.maxStack === 1));
  // With room, the rest splits too.
  const more = splitTrinkets({ ...out, slotCount: 5 });
  assert.deepEqual(more.items.map((x) => x.count), [2, 1, 1, 1, 1]);
});

test("an equipped old Trinket stack keeps one in the Trinket Slot and returns the rest to a free Slot", () => {
  const stack = { ...add(inv(9), "charm", charm).items[0], count: 3 };
  const out = splitTrinkets({ slotCount: 2, items: [], trinket: stack });
  assert.equal(out.trinket?.count, 1);
  assert.equal(out.trinket?.id, stack.id);
  assert.deepEqual(out.items.map((x) => x.count), [1, 1]);
  // No free Slot: left as it was.
  const full = splitTrinkets({ slotCount: 0, items: [], trinket: stack });
  assert.equal(full.trinket?.count, 3);
});

test("an item the GM has since made a Trinket splits too", () => {
  const was: ItemTemplate = { ...blankTemplate("item"), name: "Charm", stacking: true, maxStack: 5 };
  const saved = { ...add(inv(9), "charm", was).items[0], count: 2 };
  const out = splitTrinkets({ slotCount: 3, items: [saved], trinket: null }, trinketIn({ charm }));
  assert.deepEqual(out.items.map((x) => [x.kind, x.count]), [["trinket", 1], ["trinket", 1]]);
});

test("equipping a Trinket swaps it with the equipped one; from an old stack only one is equipped", () => {
  const a = add(inv(3), "charm", charm).items[0];
  const b = { ...add(inv(3), "charm", charm).items[0], name: "B" };
  const swapped = equipTrinket({ slotCount: 3, items: [a], trinket: b }, 0);
  assert.equal(swapped.trinket?.id, a.id);
  assert.deepEqual(swapped.items.map((x) => x.id), [b.id]);

  const stack = { ...a, count: 3 };
  const fromStack = equipTrinket({ slotCount: 3, items: [stack], trinket: b }, 0);
  assert.equal(fromStack.trinket?.count, 1);
  assert.notEqual(fromStack.trinket?.id, stack.id);
  assert.deepEqual(fromStack.items.map((x) => [x.id, x.count]), [[stack.id, 2], [b.id, 1]]);
  // The stack stays put and the old Trinket has nowhere to go: nothing changes.
  const full = { slotCount: 1, items: [stack], trinket: b };
  assert.equal(equipTrinket(full, 0), full);
  // Not a Trinket: nothing changes.
  const rock = { slotCount: 2, items: [add(inv(2), "sword", sword).items[0]], trinket: null };
  assert.equal(equipTrinket(rock, 0), rock);
});

test("a Trinket's automated effects are on only while it's in the Trinket Slot", () => {
  const c = blankCharacter("p1", "Roland");
  const held = add(inv(3), "charm", charm);
  assert.deepEqual(linkedEffects(linkInventory({ ...c, inventory: held }, { charm })), []);
  const worn = linkInventory({ ...c, inventory: equipTrinket(held, 0) }, { charm });
  assert.deepEqual(linkedEffects(worn), ["sharp", "tough", "x"]);
  // The GM's later edits to the Trinket reach it.
  const edited = linkInventory({ ...c, inventory: equipTrinket(held, 0) }, { charm: { ...charm, effectIds: ["tough"] } });
  assert.deepEqual(linkedEffects(edited), ["tough"]);
});

test("a Trinket's automated effect works in combat while equipped", () => {
  const sharp: EffectDef = {
    name: "Sharp",
    kind: "passive",
    decay: "none",
    rules: [{ id: "r1", when: "roll", checks: [{ kind: "die", dieKind: "offensive" }], actions: [{ kind: "addPower", amount: { kind: "number", n: 2 } }] }],
  };
  const ring = cleanTemplate({ name: "Ring", kind: "trinket", effectIds: ["sharp"] })!;
  const flare = cleanTemplate({ name: "Flare", kind: "tool", page: { type: "instant", cost: 0, dice: [{ kind: "blunt", sides: 1, basePower: 4 }] } })!;
  const run = (equipped: boolean) => {
    let i = add(add(inv(3), "flare", flare), "ring", ring);
    if (equipped) i = equipTrinket(i, 1);
    const c = linkInventory({ ...blankCharacter("p1", "Roland"), inventory: i }, { flare, ring });
    const aux = auxiliaryDeck(c);
    const token = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
      id, name: id, side, x, y: 2, color: "#fff",
      resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
      ...extra,
    });
    const bite: Page = { id: "bite", name: "Bite", kind: "basic", cost: 0, type: "melee", dice: [{ id: "b1", kind: "pierce", counter: false, sides: 1, basePower: 0 }], effect: "" };
    const table: TableState = {
      map: { name: "m", width: 16, height: 10 },
      tokens: { roland: token("roland", "player", 2, { ownerId: "p1", justice: 100 }), rat: token("rat", "enemy", 3, { justice: -100, pages: [bite] }) },
      log: [],
    };
    const ctx: EngineContext = {
      loadout: (id) =>
        id === "roland" ? { pages: Object.fromEntries(aux.map((x) => [x.page.id, x.page])), deck: [], aux: aux.map((x) => ({ pageId: x.page.id, itemId: x.item.id })), passiveEffects: linkedEffects(c) } : undefined,
      effectDef: (id) => ({ ...PRESET_EFFECTS, sharp })[id],
    };
    const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
    const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
    applyAction(table, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
    const card = table.combat!.decks.roland.aux[0];
    applyAction(table, { type: "aim", source: "aux", cardId: card.id }, p1, ctx);
    applyAction(table, { type: "slot", targets: ["rat"] }, p1, ctx);
    return table.tokens.rat.resources.hp;
  };
  assert.equal(run(false), 25, "in a Slot, the Ring does nothing: the Flare hits for 5");
  assert.equal(run(true), 23, "in the Trinket Slot, the Ring's Sharp adds 2 Power");
});
