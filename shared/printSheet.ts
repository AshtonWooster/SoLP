// A character sheet for paper (usability 10b): the pieces in reading order, as plain text, so the
// print view stays simple and testable. Pages in the Combat Deck come from the character's gear.
import type { Character, Page } from "./character.ts";

export interface PrintDeckRow {
  copies: number;
  name: string;
  cost: number;
  dice: string;
}

/** "Slash 2-7, Block 1-5" for a Page's dice. */
export function diceText(page: Page): string {
  return page.dice
    .map((d) => `${d.counter ? "Counter " : ""}${d.kind.charAt(0).toUpperCase()}${d.kind.slice(1)} ${d.basePower + 1}-${d.basePower + d.sides}`)
    .join(", ");
}

/** The Combat Deck as printed rows: each Page once, with its copies; Pages no longer in the gear are left out. */
export function printDeck(c: Pick<Character, "deck" | "weapons" | "armor">): PrintDeckRow[] {
  const pages = new Map<string, Page>();
  // Only Weapons bring Pages: Armor slots Passives and resistances only.
  for (const eq of c.weapons) for (const p of eq.pages) pages.set(p.id, p);
  return c.deck
    .filter((e) => e.copies > 0 && pages.has(e.pageId))
    .map((e) => {
      const p = pages.get(e.pageId)!;
      return { copies: e.copies, name: p.name || "Unnamed Page", cost: p.cost, dice: diceText(p) };
    });
}
