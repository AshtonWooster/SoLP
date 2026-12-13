// A character as a file of its own: the whole sheet (stats, gear, Pages, inventory, portrait and
// looks) and what it uses from the game's item and effect libraries, as a .solp package
// (shared/packages.ts). Download it from the character sheet; load it into any game's sheet. Nothing
// is stored: the file lives on the player's own device.
import type { Character } from "./character.ts";
import { buildPackage, planImport, type GameAssets, type ImportWrite, type SolpPackage } from "./packages.ts";
import { partsNeedingApproval } from "./permissions.ts";
import { blankCharacter } from "./ruleset.ts";
import { playersCanCreateEffects, playersCanCreateItems, proficienciesNeedApproval, type GameDoc } from "./types.ts";
import { playerSheetFromWorkshop } from "./workshop.ts";

/** The package for one character's file, with what it uses from the game's libraries. */
export function characterPackage(sheet: Character, uid: string, game: Pick<GameAssets, "items" | "effects">, meta: { gameName?: string; now: number }): SolpPackage {
  // The sheet as it stands, without what's waiting for the GM's approval.
  const { pendingEdits: _p, ...clean } = sheet;
  const assets = { characters: { [uid]: { ...clean, ownerId: uid } }, items: game.items ?? {}, effects: game.effects ?? {} } as GameAssets;
  return buildPackage(assets, [{ kind: "characters", id: uid }], { name: sheet.name.trim() || "Character", now: meta.now, ...(meta.gameName ? { game: meta.gameName } : {}) }).pkg;
}

/** A file name for the download: the character's name, tidied. */
export function characterFileName(name: string): string {
  const base = name.trim().replace(/[^\p{L}\p{N} _-]+/gu, "").replace(/\s+/g, "-").slice(0, 60) || "character";
  return `${base}.solp`;
}

/** The player character in a package, or an error for the person loading it. */
export function characterInFile(pkg: SolpPackage): Character {
  const list = Object.values(pkg.contents.characters ?? {});
  if (list.length === 1) return list[0];
  if (list.length > 1) throw new Error("That file holds more than one player character. Load a file with just one.");
  if (Object.keys(pkg.contents.npcs ?? {}).length) throw new Error("That file holds GM characters, not a player character. The GM can load it on the Characters page or with Import and export.");
  throw new Error("There's no character in that file.");
}

export interface CharacterImport {
  /** The sheet to save at games/{gameId}/characters/{uid}. */
  sheet: Character;
  /** Library entries the sheet uses that the game doesn't have yet. */
  writes: ImportWrite[];
  /** Parts of a player's sheet that wait for the GM's approval (Game settings). */
  waiting: string[];
}

/**
 * What loading a character file does in a game. The game keeps what it already has by the same name
 * (items, effects); anything else the sheet uses comes along. The GM's import goes in as it is. A
 * player's keeps their Rank, and the parts of the sheet the game asks the GM to approve wait for it,
 * like any edit; their new items and effects wait for approval too unless the game lets players make them.
 */
export function planCharacterImport(
  pkg: SolpPackage,
  assets: GameAssets,
  game: GameDoc | undefined,
  opts: { uid: string; isGm: boolean; saved?: Character; newId: () => string; now: number; builtIns?: boolean },
): CharacterImport {
  characterInFile(pkg);
  // Only the character and what it uses from the item and effect libraries.
  const only: SolpPackage = { ...pkg, contents: { characters: pkg.contents.characters, items: pkg.contents.items, effects: pkg.contents.effects } };
  const choices = Object.fromEntries(
    [...Object.keys(only.contents.items ?? {}), ...Object.keys(only.contents.effects ?? {})].map((id) => [id, "skip" as const]),
  );
  const plan = planImport(only, assets, choices, { newId: opts.newId, now: opts.now, by: opts.uid, builtIns: opts.builtIns });
  const raw = plan.characters[0]?.doc;
  if (!raw) throw new Error("There's no character in that file.");
  const writes: ImportWrite[] = [];
  for (const w of plan.writes) {
    if (w.kind !== "items" && w.kind !== "effects") continue;
    if (opts.isGm) {
      writes.push(w);
      continue;
    }
    let doc: Record<string, unknown> = { ...w.doc, createdBy: opts.uid };
    if (w.kind === "items") doc = playersCanCreateItems(game) ? doc : { ...doc, pending: true };
    else {
      doc = { ...doc, approved: playersCanCreateEffects(game) };
      if (doc.kind === "proficiency" && proficienciesNeedApproval(game)) doc = { ...doc, pending: true, approved: false };
    }
    writes.push({ ...w, doc });
  }
  const sheet: Character = { ...raw, ownerId: opts.uid, updatedAt: opts.now };
  delete sheet.pendingEdits;
  if (opts.isGm) {
    // Whatever was there before stays the player's own choice to keep out of Discord.
    if (opts.saved?.discordQuiet) sheet.discordQuiet = true;
    return { sheet, writes, waiting: [] };
  }
  const needs = partsNeedingApproval(game);
  const out = playerSheetFromWorkshop(sheet, opts.saved ?? blankCharacter(opts.uid, sheet.name), needs);
  return { sheet: { ...out, updatedAt: opts.now }, writes, waiting: Object.keys(out.pendingEdits ?? {}) };
}
