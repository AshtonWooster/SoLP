// The VFX Studio (design/vfx-studio): what a VFX is for, Attack sets (a look per die kind and
// outcome), how heavy a VFX is to draw, share codes, and which VFX play as a clash animation shows
// each die landing. All of it is worked out on each screen from what it already has (the clash
// animation, the combat's Pages, the VFX library), so none of it is saved or sent.
import type { Prefs } from "./prefs.ts";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import type { DiceKind, Page } from "./character.ts";
import type { ClashFx, FxDie, FxState, GameDoc } from "./types.ts";
import {
  cleanVfx,
  recolorLayer,
  hasBoardLayers,
  isBoardLayer,
  MAX_LAYERS,
  newLayer,
  type StrikeStyle,
  type VariantKey,
  type VfxDef,
  type VfxKind,
  type VfxLayer,
} from "./vfx.ts";

// ---- What a VFX is for ----

export type StudioScene = "token" | "attack" | "clash" | "ego" | "area" | "phone";

export const KIND_INFO: Record<VfxKind, { label: string; plural: string; hint: string; scene: StudioScene }> = {
  attack: { label: "Attack", plural: "Attacks", hint: "Pages, dice and Weapons. Plays from the attacker to the target.", scene: "attack" },
  outcome: { label: "Clash outcome", plural: "Outcomes", hint: "Won, critical, Staggered, Panic, knocked out.", scene: "clash" },
  ego: { label: "E.G.O. activation", plural: "E.G.O.", hint: "A cinematic: dim, cut-in, title, then the hit.", scene: "ego" },
  item: { label: "Item use", plural: "Items", hint: "Medkits, grenades, potions. Can be thrown.", scene: "attack" },
  status: { label: "Status effect", plural: "Status", hint: "While on, when gained, goes off or wears off.", scene: "token" },
  passive: { label: "Passive trigger", plural: "Passives", hint: "Plays when a Passive or Proficiency rule fires.", scene: "token" },
  map: { label: "On the map", plural: "Map", hint: "Areas, lingering marks, weather on the whole map.", scene: "area" },
  move: { label: "Movement", plural: "Movement", hint: "Dashes, dodges, teleports and trails.", scene: "token" },
};
export const KIND_ORDER: VfxKind[] = ["attack", "outcome", "ego", "item", "status", "passive", "map", "move"];

/** What a VFX is for: what it says, or a guess from its layers for VFX made before the Studio. */
export function kindOf(def: Pick<VfxDef, "kind" | "layers" | "play" | "cinematic" | "perHit" | "variants">): VfxKind {
  if (def.kind) return def.kind;
  if (def.cinematic) return "ego";
  if (def.perHit || def.variants) return "attack";
  const types = new Set(def.layers.map((l) => l.type));
  if (types.has("weather") || types.has("area") || types.has("decal") || types.has("rain")) return "map";
  if (types.has("travel") || types.has("strike")) return "attack";
  if (types.size === 1 && types.has("afterimage")) return "move";
  return "status";
}

// ---- Attack sets ----

export const VARIANT_INFO: Record<VariantKey, { label: string; group: "die" | "outcome"; hint: string }> = {
  slash: { label: "Slash", group: "die", hint: "A Slash die lands" },
  pierce: { label: "Pierce", group: "die", hint: "A Pierce die lands" },
  blunt: { label: "Blunt", group: "die", hint: "A Blunt die lands" },
  block: { label: "Block", group: "die", hint: "A Block die wins its clash (plays on its owner)" },
  evade: { label: "Evade", group: "die", hint: "An Evade die wins its clash (plays on its owner)" },
  counter: { label: "Counter die", group: "die", hint: "A Counter Die lands" },
  won: { label: "Clash won", group: "outcome", hint: "Plays on the winner of a clash" },
  crit: { label: "Critical (max roll)", group: "outcome", hint: "A die rolls its highest number" },
  stagger: { label: "Staggered", group: "outcome", hint: "The hit Staggers the target" },
  ko: { label: "Knocked out", group: "outcome", hint: "The hit knocks the target out" },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The look for one die kind or outcome of an Attack set: the base with its variant's changes, its own look, or null when it's turned off. */
export function variantDef(def: VfxDef, key: VariantKey): VfxDef | null {
  const v = def.variants?.[key];
  const { variants: _v, ...base } = def;
  if (!v) return base;
  if (v.off) return null;
  if (v.own) return { ...base, layers: v.own };
  let layers = def.layers.map((l) => {
    let out = recolorLayer(l, v.hue ?? 0);
    if (v.scale) out = { ...out, size: Math.round(out.size * v.scale * 100) / 100 };
    if (l.type === "strike" && v.strike) out = { ...out, strike: v.strike };
    if (l.type === "strike" && v.follow) out = { ...out, follow: true };
    if (l.type === "travel" && v.path) out = { ...out, path: v.path };
    if (l.type === "text" && v.text) out = { ...out, text: v.text };
    return out;
  });
  if (v.text && !layers.some((l) => l.type === "text") && layers.length < MAX_LAYERS) layers = [...layers, { ...newLayer("text"), id: `${key}-text`, text: v.text }];
  const screen = { ...base.screen };
  if (v.shake !== undefined) {
    if (v.shake > 0) screen.shake = v.shake;
    else delete screen.shake;
  }
  if (v.hitStop !== undefined) {
    if (v.hitStop > 0) screen.hitStop = v.hitStop;
    else delete screen.hitStop;
  }
  const out: VfxDef = { ...base, layers };
  if (Object.keys(screen).length) out.screen = screen;
  else delete out.screen;
  return out;
}

/** "Base + 2 changes", "Own look", "Off" or "Base look": how a variant differs, for the Variants tab. */
export function variantSummary(def: VfxDef, key: VariantKey): { mode: "base" | "changed" | "own" | "off"; label: string; changes: string[] } {
  const v = def.variants?.[key];
  if (!v) return { mode: "base", label: "Base look", changes: [] };
  if (v.off) return { mode: "off", label: "No VFX", changes: [] };
  if (v.own) return { mode: "own", label: "Own look", changes: [`${v.own.length} layer${v.own.length === 1 ? "" : "s"}`] };
  const changes: string[] = [];
  if (v.strike) changes.push(`Strike: ${v.strike}`);
  if (v.path) changes.push(`Travel: ${v.path}`);
  if (v.follow) changes.push("follows the swing");
  if (v.hue) changes.push(`hue ${v.hue > 0 ? "+" : ""}${v.hue}°`);
  if (v.scale) changes.push(`size ${v.scale}×`);
  if (v.text) changes.push(`“${v.text}”`);
  if (v.shake !== undefined) changes.push(`shake ${v.shake}`);
  if (v.hitStop !== undefined) changes.push(`hit-stop ${v.hitStop} ms`);
  return { mode: changes.length ? "changed" : "base", label: changes.length ? `Base + ${changes.length} change${changes.length === 1 ? "" : "s"}` : "Base look", changes };
}

/** A copy of a VFX with its board layers (and Strike angle) scaled, for a hit that grows with damage. */
export function scaledDef(def: VfxDef, scale: number): VfxDef {
  if (scale === 1) return def;
  return { ...def, layers: def.layers.map((l) => (isBoardLayer(l) ? { ...l, size: Math.round(l.size * scale * 100) / 100 } : l)) };
}

/** How much bigger a hit's VFX plays for the damage it did: 1 at no damage, up to `grow` at FULL_DAMAGE or more. */
export const FULL_DAMAGE = 20;
export function growScale(def: Pick<VfxDef, "grow">, damage: number): number {
  if (!def.grow || damage <= 0) return 1;
  return Math.round((1 + (def.grow - 1) * Math.min(1, damage / FULL_DAMAGE)) * 100) / 100;
}

// ---- How heavy it is to draw ----

/**
 * A rough cost of drawing a VFX on an older phone: particles count most, then curves, board layers
 * and the rest. 0 to 1; "Light" below a third, "Heavy" above two thirds.
 */
export function vfxWeight(def: Pick<VfxDef, "layers">): { score: number; label: "Light" | "Medium" | "Heavy" } {
  let w = 0;
  for (const l of def.layers) {
    if (l.type === "particles" || l.type === "rain" || l.type === "weather") w += 0.4 + (l.count ?? 8) * 0.06 + (l.trail ? 0.3 : 0);
    else if (isBoardLayer(l)) w += 0.6;
    else if (l.type !== "sound") w += 0.3;
    if (l.curves) w += 0.25;
    if (l.colors) w += 0.15;
  }
  const score = Math.round(Math.min(1, w / 9) * 100) / 100;
  return { score, label: score < 0.34 ? "Light" : score < 0.67 ? "Medium" : "Heavy" };
}

// ---- Share codes ----

export const VFX_CODE_PREFIX = "SOLPVFX1-";
export const MAX_VFX_CODE = 30_000;

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** A VFX as one line of text to paste into another game (what it plays on stays behind: those are this game's Effects). */
export function encodeVfx(def: VfxDef): string {
  const { statuses: _s, updatedAt: _u, credit: _c, ...rest } = cleanVfx(def);
  return VFX_CODE_PREFIX + toBase64Url(deflateSync(strToU8(JSON.stringify(rest)), { level: 9 }));
}

/** Reads a VFX code back, cleaned like any saved VFX. Throws a friendly error for anything else. */
export function decodeVfx(code: string): VfxDef {
  const text = code.trim().replace(/\s+/g, "");
  if (!text.startsWith(VFX_CODE_PREFIX)) throw new Error(`That isn't a VFX code. They start with ${VFX_CODE_PREFIX}`);
  if (text.length > MAX_VFX_CODE) throw new Error("That VFX code is too long.");
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(inflateSync(fromBase64Url(text.slice(VFX_CODE_PREFIX.length)))));
  } catch {
    throw new Error("That VFX code is cut off or changed. Copy it again.");
  }
  const def = cleanVfx({ ...(raw as object), statuses: [] });
  if (!def.layers.length) throw new Error("That VFX code has no layers in it.");
  return def;
}

// ---- At the table: VFX for each die as the clash animation shows it landing ----

/** Game-wide looks for clash outcomes (Game settings' "vfxOutcomes"), by VFX id. Missing: none. */
export type OutcomeKey = "won" | "crit" | "stagger" | "panic" | "ko";
export type VfxOutcomes = Partial<Record<OutcomeKey, string>>;
export const OUTCOME_KEYS: { key: OutcomeKey; label: string; hint: string }[] = [
  { key: "won", label: "Clash won", hint: "On the winner of each clash" },
  { key: "crit", label: "Critical (max roll)", hint: "On the target, when a die rolls its highest number" },
  { key: "stagger", label: "Staggered", hint: "On a character as they're Staggered" },
  { key: "panic", label: "Panic", hint: "On a character as they Panic" },
  { key: "ko", label: "Knocked out", hint: "On a character as they're knocked out" },
];

/** One VFX to play as a die lands: on `on`, coming from `from` for Travel layers. */
export interface StepPlay {
  key: string;
  def: VfxDef;
  on: string;
  from?: string;
  /** Board layers grow with the hit's damage. */
  scale: number;
}

/** The Page's (or its Weapon's) Attack set that plays on each hit, if any. */
export function attackSetFor(page: Pick<Page, "vfxIds" | "weaponVfx"> | undefined, library: Record<string, VfxDef> | undefined): { id: string; def: VfxDef } | undefined {
  if (!page || !library) return undefined;
  for (const id of [...(page.vfxIds ?? []), ...(page.weaponVfx && !page.vfxIds?.length ? [page.weaponVfx] : [])]) {
    const raw = library[id];
    if (!raw) continue;
    const def = cleanVfx(raw);
    if (def.perHit && def.layers.length) return { id, def };
  }
  return undefined;
}

/** A die's own VFX (Dice.vfxId, carried on the clash data as FxDie.vfx), if it's still in the library and has layers. */
export function dieVfxFor(die: Pick<FxDie, "vfx"> | undefined, library: Record<string, VfxDef> | undefined): { id: string; def: VfxDef } | undefined {
  const id = die?.vfx;
  if (!id || !library?.[id]) return undefined;
  const def = cleanVfx(library[id]);
  return def.layers.length ? { id, def } : undefined;
}

/** The E.G.O. cinematic on a Page's VFX, if any. */
export function cinematicFor(page: Pick<Page, "vfxIds"> | undefined, library: Record<string, VfxDef> | undefined): { id: string; def: VfxDef } | undefined {
  if (!page || !library) return undefined;
  for (const id of page.vfxIds ?? []) {
    const raw = library[id];
    if (!raw) continue;
    const def = cleanVfx(raw);
    if (def.cinematic) return { id, def };
  }
  return undefined;
}

const OFFENSIVE = new Set<DiceKind>(["slash", "pierce", "blunt"]);
/** A die rolled its highest number. */
export const isCrit = (d: FxDie) => d.power - d.basePower >= d.sides;
const dieKey = (d: FxDie): VariantKey => (d.counter ? "counter" : d.kind);

/** Both sides' state before a step of the animation: the step before's, or the resolution's start. */
export function stateBefore(fx: ClashFx, round: number): FxState | undefined {
  for (let r = round - 1; r >= 0; r--) if (fx.rounds[r]?.after) return fx.rounds[r].after;
  return fx.before;
}

/**
 * The VFX to play as a step of a clash's animation shows its result: each landing die's look from
 * its Page's Attack set (by die kind; Block and Evade on their own side), the set's or the game's
 * outcome looks (clash won, critical, Staggered, Panic, knocked out), sized up for big hits.
 */
export function stepPlays(
  fx: ClashFx,
  round: number,
  pages: Record<string, Page> | undefined,
  library: Record<string, VfxDef> | undefined,
  outcomes: VfxOutcomes | undefined,
): StepPlay[] {
  const r = fx.rounds[round];
  if (!r || !library) return [];
  const out: StepPlay[] = [];
  const before = stateBefore(fx, round);
  const after = r.after;
  const hp = (s: FxState | undefined, id: string) => s?.[id]?.resources.hp ?? 0;
  const damage = (id: string) => Math.max(0, hp(before, id) - hp(after, id));
  const seen = new Set<string>();
  const add = (key: string, def: VfxDef | null | undefined, on: string, from?: string, scale = 1) => {
    if (!def || !def.layers.length || seen.has(`${key}:${on}`)) return;
    seen.add(`${key}:${on}`);
    out.push({ key: `${fx.id}:${round}:${key}:${on}`, def: scale === 1 ? def : scaledDef(def, scale), on, from, scale });
  };
  const outcome = (key: OutcomeKey, on: string, set?: VfxDef) => {
    const fromSet = set && key !== "panic" && set.variants?.[key as VariantKey] ? variantDef(set, key as VariantKey) : undefined;
    if (fromSet !== undefined) return add(`o-${key}`, fromSet, on);
    const id = outcomes?.[key];
    if (id && library[id]) add(`o-${key}`, cleanVfx(library[id]), on);
  };
  /** A die of `owner` (its Page `pageId`) winning or landing against `other`. */
  const lands = (owner: string, pageId: string | undefined, die: FxDie | undefined, other: string, won: boolean) => {
    if (!die) return;
    const pageSet = attackSetFor(pageId ? pages?.[pageId] : undefined, library);
    const own = dieVfxFor(die, library);
    // A die's own VFX takes the place of the Page's Attack set look for it; an Attack set on the die
    // also brings its outcome looks, while a plain VFX leaves those to the Page's set.
    const set = own?.def.perHit ? own : pageSet;
    const look = own ?? set;
    if (look) {
      const key = dieKey(die);
      const def = look.def.perHit ? variantDef(look.def, key) : look.def;
      const defensive = !die.counter && !OFFENSIVE.has(die.kind);
      add(`d-${look.id}-${key}`, def, defensive ? owner : other, defensive ? undefined : owner, defensive ? 1 : growScale(look.def, damage(other)));
    }
    if (set) {
      if (isCrit(die)) outcome("crit", other, set.def);
      else if (won) outcome("won", owner, set.def);
    } else if (isCrit(die)) outcome("crit", other);
    else if (won) outcome("won", owner);
  };
  const pageOf = (id: string) => (id === fx.a ? fx.idA : (fx.ids?.[id] ?? (id === fx.b ? fx.idB : undefined)));
  if (r.vs) {
    for (const [target, side] of Object.entries(r.vs)) {
      const aDie = r.a ?? r.aDice?.[0];
      if (side.result === "a" || side.result === "hit") lands(fx.a, fx.idA, aDie, target, side.result === "a");
      else if (side.result === "b") lands(target, pageOf(target), side.die ?? side.dice?.[0], fx.a, true);
    }
  } else if (r.result === "a") lands(fx.a, fx.idA, r.a ?? r.aDice?.[0], fx.b, !!r.b);
  else if (r.result === "b") lands(fx.b, fx.idB, r.b, fx.a, !!r.a);
  else if (r.result === "hit") {
    if (r.a || r.aDice) lands(fx.a, fx.idA, r.a ?? r.aDice?.[0], fx.b, false);
    else if (r.b) lands(fx.b, fx.idB, r.b, fx.a, false);
  }
  // Characters Staggered, Panicking or knocked out by this step.
  const attackerOf = (id: string) => (id === fx.a ? fx.b : fx.a);
  for (const id of Object.keys(after ?? {})) {
    const was = before?.[id]?.status ?? {};
    const now = after?.[id]?.status ?? {};
    const set = attackSetFor(pages?.[pageOf(attackerOf(id)) ?? ""], library)?.def;
    if (now.knockedOut && !was.knockedOut) outcome("ko", id, set);
    else if (now.staggered && !was.staggered) outcome("stagger", id, set);
    if (now.panic && !was.panic) outcome("panic", id);
  }
  return out;
}

/** The Page's Attack set's look for a die kind, for the Studio's preview and tests. */
export function previewVariant(def: VfxDef, key: VariantKey): VfxDef | null {
  return variantDef(def, key);
}

/** A ready-made Attack set: one base look with a variant per die kind and the main outcomes. */
export function bladeSet(name = "Blade set"): VfxDef {
  const strike = (style: StrikeStyle, extra: Partial<VfxLayer> = {}): VfxLayer => ({ ...newLayer("strike"), strike: style, ...extra });
  return cleanVfx({
    name,
    kind: "attack",
    perHit: true,
    play: "proc",
    target: "them",
    statuses: [],
    screen: { shake: 2 },
    grow: 1.6,
    layers: [strike("slash", { color: "#ffffff", color2: "#ff9a3c", size: 1.8, follow: true }), { ...newLayer("particles"), shape: "spark", flow: "burst", color: "#fff3b0", color2: "#ff9a3c", count: 10, speed: 1.6, trail: 1.5 }],
    variants: {
      pierce: { strike: "slash", scale: 0.8, hue: 180, follow: true },
      blunt: { strike: "impact", scale: 1.2, shake: 4 },
      block: { own: [{ ...newLayer("aura"), aura: "ring", color: "#ffd77a", opacity: 0.9, size: 1.2, length: 0.6 }] },
      evade: { own: [{ ...newLayer("afterimage"), color: "#8fb0d9", count: 3 }] },
      counter: { hue: 200 },
      crit: { scale: 1.5, hitStop: 100, text: "CRITICAL!" },
      stagger: { strike: "shockwave", text: "STAGGER" },
    },
  });
}

export { hasBoardLayers, recolorLayer };
export { shiftHue } from "./vfx.ts";

// ---- Ready-made looks for the New VFX dialog ----

const L = (type: VfxLayer["type"], extra: Partial<VfxLayer> = {}): VfxLayer => ({ ...newLayer(type), ...extra });

/** Ready-made starting points for each kind (besides the status looks in VFX_TEMPLATES). Each makes a fresh copy. */
export const STUDIO_TEMPLATES: { key: string; name: string; kind: VfxKind; hint: string; make: () => VfxDef }[] = [
  { key: "blade", name: "Blade set", kind: "attack", hint: "A slash per hit, a look for each die kind", make: () => bladeSet() },
  {
    key: "bolt",
    name: "Fire bolt",
    kind: "attack",
    hint: "Flies from the user and bursts on the target",
    make: () => cleanVfx({ name: "Fire bolt", kind: "attack", play: "proc", target: "them", statuses: [], screen: { shake: 1.5 }, layers: [L("travel", { color: "#ff7a2a", color2: "#fff2c0", trail: 2 }), L("particles", { shape: "spark", flow: "burst", color: "#ffb347", count: 12, speed: 1.6, trail: 1 })] }),
  },
  {
    key: "crit",
    name: "Critical pop",
    kind: "outcome",
    hint: "Big word, impact and a short hit-stop",
    make: () => cleanVfx({ name: "Critical", kind: "outcome", play: "proc", statuses: [], screen: { shake: 3, hitStop: 120, flash: "#fff3d0", flashOpacity: 0.3 }, layers: [L("strike", { strike: "impact", color: "#fff6d8", color2: "#ff8a3d", size: 1.8 }), L("text", { text: "CRITICAL!" })] }),
  },
  {
    key: "stagger",
    name: "Staggered",
    kind: "outcome",
    hint: "Shockwave and a stamp",
    make: () => cleanVfx({ name: "Staggered", kind: "outcome", play: "proc", statuses: [], screen: { shake: 4 }, layers: [L("strike", { strike: "shockwave", color: "#ffe08a", color2: "#ffb000", size: 2 }), L("text", { text: "STAGGER", color: "#ffe08a", color2: "#b36b00" })] }),
  },
  {
    key: "ego",
    name: "E.G.O. cut-in",
    kind: "ego",
    hint: "Dim, a red band with the Page's name, then a heavy cross",
    make: () => cleanVfx({ name: "E.G.O.", kind: "ego", play: "proc", target: "them", statuses: [], cinematic: { seconds: 2.6 }, screen: { shake: 5, hitStop: 160, dim: 0.4 }, layers: [L("strike", { strike: "cross", color: "#ffffff", color2: "#d4213d", size: 2.4 }), L("particles", { shape: "spark", flow: "burst", color: "#ffd7d7", color2: "#d4213d", count: 18, speed: 1.8, trail: 1.5 })] }),
  },
  {
    key: "heal",
    name: "Medkit",
    kind: "item",
    hint: "A green glow and rising crosses",
    make: () => cleanVfx({ name: "Medkit", kind: "item", play: "proc", statuses: [], layers: [L("aura", { aura: "glow", color: "#5ce08a", opacity: 0.7 }), L("particles", { shape: "glyph", glyph: "✚", flow: "rise", color: "#9cffbd", count: 8 }), L("text", { text: "+HP", color: "#d9ffe6", color2: "#1f9a52", size: 0.9 })] }),
  },
  {
    key: "grenade",
    name: "Grenade",
    kind: "item",
    hint: "Thrown in an arc, blows up a round area and leaves a scorch",
    make: () => cleanVfx({ name: "Grenade", kind: "item", play: "proc", target: "them", statuses: [], screen: { shake: 5, flash: "#ffcf8a", flashOpacity: 0.35 }, layers: [L("travel", { path: "lob", color: "#4b5a3a", color2: "#c8d6a0" }), L("area", { area: "circle", size: 1.5, length: 0.6 }), L("decal", { mark: "scorch", rounds: 3 })] }),
  },
  {
    key: "fire-zone",
    name: "Burning ground",
    kind: "map",
    hint: "A round area of fire that leaves scorch marks",
    make: () => cleanVfx({ name: "Burning ground", kind: "map", play: "proc", statuses: [], layers: [L("area", { area: "circle", size: 2, length: 2.5 }), L("decal", { mark: "scorch", rounds: 2 })] }),
  },
  {
    key: "arrows",
    name: "Arrow rain",
    kind: "map",
    hint: "Volleys falling over an area",
    make: () => cleanVfx({ name: "Arrow rain", kind: "map", play: "proc", statuses: [], screen: { shake: 1 }, layers: [L("rain", { size: 2, count: 20 })] }),
  },
  {
    key: "weather-rain",
    name: "Rainy night",
    kind: "map",
    hint: "Weather over the whole map (pick it in the Map editor)",
    make: () => cleanVfx({ name: "Rainy night", kind: "map", play: "loop", statuses: [], layers: [L("weather", { weather: "rain" }), L("weather", { weather: "fog", color: "#9aa6b8", opacity: 0.3, count: 5 })] }),
  },
  {
    key: "dash",
    name: "Dash",
    kind: "move",
    hint: "Afterimages along the way",
    make: () => cleanVfx({ name: "Dash", kind: "move", play: "proc", statuses: [], layers: [L("afterimage", { count: 4 })] }),
  },
  {
    key: "passive-flash",
    name: "Passive flash",
    kind: "passive",
    hint: "A quick ring and a word when the Passive fires",
    make: () => cleanVfx({ name: "Passive flash", kind: "passive", play: "proc", statuses: [], layers: [L("aura", { aura: "ring", color: "#ffd77a", length: 0.6 }), L("text", { text: "Counter!", size: 0.8 })] }),
  },
];

/** Options for the Studio's VFX on one screen, from the game's settings and the person's preferences. */
export interface StudioOptions {
  outcomes?: VfxOutcomes;
  /** Account preference "E.G.O. cinematics" (shared/prefs.ts). */
  cinematics?: boolean;
  /** Account preference "Marks on the map" (shared/prefs.ts). */
  marks?: boolean;
  /** How loud VFX sounds play here (0 or missing: they don't). */
  sound?: number;
}

/**
 * The Studio's options for a screen: outcome looks from the game's settings, cinematics and marks from
 * the person's own preferences; `sound` is how loud VFX sounds play there (0: not at all).
 */
export function studioOptions(game: GameDoc | undefined, prefs: Pick<Prefs, "egoCinematics" | "mapMarks">, sound = 0): StudioOptions {
  return { outcomes: game?.settings?.vfxOutcomes, cinematics: prefs.egoCinematics, marks: prefs.mapMarks, sound };
}
