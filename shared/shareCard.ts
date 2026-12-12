// "Share" on a character sheet: what goes on the picture a player posts to Discord or saves (the
// Fixer License, Stats and Combat Deck). This file says what's on it, as plain text, so it's
// testable; src/components/share/ShareCard.tsx draws it on a canvas in the browser. Nothing is
// uploaded or stored.
import type { Character, Page } from "./character.ts";
import type { StatFormulas } from "./formulas.ts";
import { maxResources, PRIMARY_STATS, secondaryStatsFor } from "./ruleset.ts";

export interface ShareOptions {
  /** Leave out Health and the other Resources, and the Stats. */
  hideStats?: boolean;
  /** Leave out the Combat Deck. */
  hideDeck?: boolean;
}

export interface ShareCardModel {
  title: string;
  name: string;
  subtitle: string;
  resources: { key: "hp" | "stagger" | "sanity" | "light"; label: string; value: number }[];
  stats: string[];
  tags: { text: string; kind: "proficiency" | "weapon" | "armor" | "augment" }[];
  pages: { name: string; copies: number; cost: number; dice: { kind: string; range: string }[]; image?: string }[];
  /** Pages past the ones drawn. */
  morePages: number;
  portrait?: string;
  footer: string;
}

/** Pages drawn on the card; the rest are counted. */
export const SHARE_PAGES = 6;

export function shareCardModel(c: Character, formulas: StatFormulas, opts: ShareOptions & { gameName?: string } = {}): ShareCardModel {
  const d = c.details;
  const max = maxResources(c, formulas);
  const pages = new Map<string, Page>();
  for (const w of c.weapons) for (const p of w.pages) pages.set(p.id, p);
  const deck = c.deck.filter((e) => e.copies > 0 && pages.has(e.pageId));
  const stats = opts.hideStats
    ? []
    : [
        ...PRIMARY_STATS.map((s) => `${s.label} ${c.primary[s.key] ?? 0}`),
        ...secondaryStatsFor(c.secondary)
          .filter((s) => (c.secondary[s.key] ?? 0) > 0)
          .map((s) => `${s.label} ${c.secondary[s.key]}`),
      ];
  return {
    title: `Fixer License · Rank ${c.rank}`,
    name: c.name.trim() || "Unnamed character",
    subtitle: [d.occupation, d.age && `Age ${d.age}`, d.birthplace && `From ${d.birthplace}`].filter(Boolean).join(" · "),
    resources: opts.hideStats
      ? []
      : [
          { key: "hp", label: "Health", value: max.maxHp },
          { key: "stagger", label: "Stagger", value: max.maxStagger },
          { key: "sanity", label: "Sanity", value: max.maxSanity },
          { key: "light", label: "Light", value: max.maxLight },
        ],
    stats,
    tags: [
      ...c.proficiencies.filter((p) => p.name).map((p) => ({ text: p.name, kind: "proficiency" as const })),
      ...(c.augment.name ? [{ text: c.augment.name, kind: "augment" as const }] : []),
      ...c.weapons.filter((w) => w.name).map((w) => ({ text: w.name, kind: "weapon" as const })),
      ...(c.armor?.name ? [{ text: c.armor.name, kind: "armor" as const }] : []),
    ].slice(0, 10),
    pages: opts.hideDeck
      ? []
      : deck.slice(0, SHARE_PAGES).map((e) => {
          const p = pages.get(e.pageId)!;
          return {
            name: p.name || "Unnamed Page",
            copies: e.copies,
            cost: p.cost,
            dice: p.dice.map((x) => ({ kind: x.kind, range: `${x.basePower + 1}-${x.basePower + x.sides}` })),
            ...(p.image ? { image: p.image } : {}),
          };
        }),
    morePages: opts.hideDeck ? 0 : Math.max(0, deck.length - SHARE_PAGES),
    ...(c.portrait ? { portrait: c.portrait } : {}),
    footer: ["SoLP", opts.gameName].filter(Boolean).join(" · "),
  };
}
