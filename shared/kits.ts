// Starting kits: builds the GM saves from a character sheet (Stats, Weapons with their Pages, Armor,
// Combat Deck, Augment, Proficiencies and E.G.O.) so a new player can pick one and start playing,
// then change anything in the usual creator. Each kit is a document in games/{gameId}/kits/{kitId}:
// the GM writes them; players read them only on the "Create your character" page, so there are no
// reads during play. Picking a kit goes through the normal sheet save, so parts the GM approves
// still wait for approval.
import type { Character } from "./character.ts";

/** Kits a game keeps; more than this is a library, not a starting choice. */
export const MAX_KITS = 12;
export const KIT_NAME_MAX = 60;
export const KIT_TEXT_MAX = 300;

/** The parts of a sheet a kit carries. Name, story, portrait, Rank and inventory stay the player's. */
export const KIT_FIELDS = ["primary", "secondary", "proficiencies", "augment", "weapons", "armor", "deck", "ego"] as const;
type KitField = (typeof KIT_FIELDS)[number];

export type KitBuild = Pick<Character, KitField>;

export interface StartingKit {
  name: string;
  /** One line for the picker: "Quick blade, light armour". */
  description: string;
  build: KitBuild;
  createdAt: number;
}

/** A kit from a sheet: a deep copy of only the build, with broken marks and pending edits left behind. */
export function kitFromCharacter(c: Character, name: string, description = "", now = Date.now()): StartingKit {
  const build = {} as Record<KitField, unknown>;
  for (const f of KIT_FIELDS) build[f] = structuredClone(c[f]);
  const b = build as unknown as KitBuild;
  b.weapons = b.weapons.map((w) => {
    const { broken: _b, ...rest } = w as typeof w & { broken?: boolean };
    return rest;
  });
  if (b.armor) {
    const { broken: _b, ...rest } = b.armor as typeof b.armor & { broken?: boolean };
    b.armor = rest;
  }
  return { name: name.trim().slice(0, KIT_NAME_MAX) || c.name.trim().slice(0, KIT_NAME_MAX) || "Starting kit", description: description.trim().slice(0, KIT_TEXT_MAX), build: b, createdAt: now };
}

/** The sheet with the kit's build in place; the player's name, details, Rank and inventory stay. */
export function applyKit<C extends Character>(c: C, kit: Pick<StartingKit, "build">): C {
  const next = { ...c };
  for (const f of KIT_FIELDS) {
    const v = kit.build[f];
    if (v !== undefined) (next as Record<string, unknown>)[f] = structuredClone(v);
  }
  return next;
}

/** "Thorn Rapier · Leather Coat · 9 Pages": what a kit holds, for the picker. */
export function kitSummary(kit: Pick<StartingKit, "build">): string {
  const b = kit.build;
  const pages = (b.deck ?? []).reduce((n, e) => n + e.copies, 0);
  return [
    ...(b.weapons ?? []).map((w) => w.name).filter(Boolean),
    b.armor?.name,
    (b.proficiencies ?? []).filter((p) => p.name).map((p) => p.name).join(", "),
    pages ? `${pages} Page${pages === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
