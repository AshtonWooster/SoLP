// The Page library: Combat Pages the GM keeps for the game (games/{gameId}/pages/{pageId}), to copy
// onto characters, or fill from a spreadsheet (shared/csvImport.ts). Only the GM reads or writes it
// (firestore.rules). Each Page is its own small document named by the Page's id.
//
// A copy put on a character is a copy: editing the library later doesn't change Pages already handed
// out, the same as Pages on Equipment today.
import type { Dice, DiceKind, Page, PageType } from "./character.ts";
import { keepCredit } from "./credit.ts";
import { newId } from "./id.ts";
import { cleanEffectIds, MAX_DIE_EFFECTS, MAX_PAGE_EFFECTS, MAX_PAGE_VFX } from "./ruleset.ts";

export interface LibraryPage extends Page {
  updatedAt: number;
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
}

export const PAGE_TYPES: PageType[] = ["melee", "ranged", "massSummation", "massIndividual", "instant"];
export const DICE_KINDS: DiceKind[] = ["slash", "pierce", "blunt", "block", "evade"];
export const MAX_PAGE_DICE = 8;
export const PAGE_NAME_MAX = 120;
export const PAGE_EFFECT_MAX = 2000;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return v !== null && v !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export function cleanDie(raw: unknown): Dice {
  const d = (raw && typeof raw === "object" ? raw : {}) as Partial<Dice>;
  const die: Dice = {
    id: typeof d.id === "string" && ID_RE.test(d.id) ? d.id : newId(),
    kind: DICE_KINDS.includes(d.kind as DiceKind) ? (d.kind as DiceKind) : "slash",
    counter: d.counter === true,
    sides: int(d.sides, 1, 100, 4),
    basePower: int(d.basePower, -99, 99, 0),
  };
  const effect = str(d.effect, 500);
  if (effect.trim()) die.effect = effect;
  const ids = Array.isArray(d.effectIds) ? [...new Set(d.effectIds.filter((x): x is string => typeof x === "string" && !!x).map((x) => x.slice(0, 80)))].slice(0, MAX_DIE_EFFECTS) : [];
  if (ids.length) die.effectIds = ids;
  const vfx = str(d.vfxId, 80);
  if (vfx) die.vfxId = vfx;
  return die;
}

/** The most targets a Mass Attack Page can be limited to, and the furthest an Instant Page can reach. */
export const MAX_PAGE_TARGETS = 20;
export const MAX_INSTANT_RANGE = 50;

/** A Page as saved to the library: known fields only, each in range. */
export function cleanLibraryPage(raw: unknown, now = Date.now()): LibraryPage {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<LibraryPage>;
  const p: LibraryPage = {
    id: typeof r.id === "string" && ID_RE.test(r.id) ? r.id : newId(),
    name: str(r.name, PAGE_NAME_MAX).trim() || "New Page",
    kind: r.kind === "special" ? "special" : "basic",
    cost: int(r.cost, 0, 99, 0),
    type: PAGE_TYPES.includes(r.type as PageType) ? (r.type as PageType) : "melee",
    dice: (Array.isArray(r.dice) ? r.dice : []).slice(0, MAX_PAGE_DICE).map(cleanDie),
    effect: str(r.effect, PAGE_EFFECT_MAX),
    updatedAt: now,
  };
  const effectIds = cleanEffectIds(r.effectIds, MAX_PAGE_EFFECTS);
  if (effectIds) p.effectIds = effectIds;
  const vfxIds = cleanEffectIds(r.vfxIds, MAX_PAGE_VFX);
  if (vfxIds) p.vfxIds = vfxIds;
  if (Number.isFinite(Number(r.vfxHue)) && Math.round(Number(r.vfxHue)) % 360 !== 0) p.vfxHue = Math.max(-180, Math.min(180, Math.round(Number(r.vfxHue))));
  const image = str(r.image, 2000);
  if (/^https?:\/\//.test(image)) p.image = image;
  if ((p.type === "massSummation" || p.type === "massIndividual") && r.maxTargets !== undefined) p.maxTargets = int(r.maxTargets, 1, MAX_PAGE_TARGETS, 1);
  if (p.type === "instant" && r.instantRange !== undefined) p.instantRange = int(r.instantRange, 0, MAX_INSTANT_RANGE, 1);
  return keepCredit(p, r);
}

/**
 * Moves the description an older Page kept on one of its dice into the Page's own description, at the
 * bottom of the card ("Die 2: On Hit: …"), and takes it off the die. Nothing changes until someone asks
 * for it in the editor: saved Pages keep showing their dice's text as they always did.
 */
export function moveDieTextToPage(page: Page, dieIndex: number): Page {
  const die = page.dice[dieIndex];
  const text = die?.effect?.trim();
  if (!die || !text) return page;
  const { effect: _e, ...bare } = die;
  const line = page.dice.length > 1 ? `Die ${dieIndex + 1}: ${text}` : text;
  const effect = page.effect.trim() ? `${page.effect.trimEnd()}\n${line}` : line;
  return { ...page, effect, dice: page.dice.map((d, i) => (i === dieIndex ? bare : d)) };
}

/** A copy of a library Page to put on a character: new ids, without the library's own fields. */
export function pageFromLibrary(lp: LibraryPage): Page {
  const { updatedAt: _u, credit: _c, ...page } = structuredClone(lp);
  return { ...page, id: newId(), dice: page.dice.map((d) => ({ ...d, id: newId() })) };
}

/** A character's Page saved to the library (its id kept, so saving it twice updates one entry). */
export function pageToLibrary(page: Page, now = Date.now()): LibraryPage {
  const { range: _r, meleeRange: _m, noAmmo: _n, nonLethal: _nl, weaponStyle: _w, weaponId: _wi, weaponName: _wn, throwRange: _tr, thrown: _t, weaponVfx: _wv, ...rest } = page;
  return cleanLibraryPage(rest, now);
}

/** Library Pages whose name or effect has every word of the search, and (optionally) only those missing art. */
export function filterPages<T extends Page>(pages: T[], search: string, missingArt = false): T[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return pages
    .filter((p) => !missingArt || !p.image)
    .filter((p) => words.every((w) => p.name.toLowerCase().includes(w) || p.effect.toLowerCase().includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "Slash d6+2, Block d4" for lists. */
export function diceSummary(p: Pick<Page, "dice">): string {
  return p.dice.map((d) => `${d.kind[0].toUpperCase()}${d.kind.slice(1)} d${d.sides}${d.basePower ? (d.basePower > 0 ? `+${d.basePower}` : d.basePower) : ""}${d.counter ? " (counter)" : ""}`).join(", ");
}
