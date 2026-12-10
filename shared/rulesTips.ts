/**
 * "Rules tips during play" (Game setting rulesTips, off by default): the first time a Clash, a Mass
 * Attack, a Stagger or a Panic happens at the table, each screen shows a short tip once, with a
 * link to the /learn lesson that teaches it. Nothing is stored in the game: which tips this device
 * has already shown lives in localStorage (src/components/RulesTip.tsx).
 */
import type { GameDoc, TableState } from "./types.ts";

export type TipKind = "clash" | "mass" | "stagger" | "panic";

export interface RulesTipText {
  kind: TipKind;
  title: string;
  text: string;
  /** The /learn lesson that teaches it. */
  lesson: string;
  /** The rules section it cites (src/rules/rules-index.json). */
  rule: string;
}

export const RULES_TIPS: Record<TipKind, RulesTipText> = {
  clash: {
    kind: "clash",
    title: "That was a Clash",
    text: "Two Pages met on the same die. Each pair of dice rolls; the higher Final Power wins and hits, and a Draw cancels both.",
    lesson: "clash-lab",
    rule: "dice-clashing",
  },
  mass: {
    kind: "mass",
    title: "That was a Mass Attack",
    text: "One Page hit several targets at once. Each target could defend with a Page of their own.",
    lesson: "mass",
    rule: "mass-attack-pages",
  },
  stagger: {
    kind: "stagger",
    title: "Someone is Staggered",
    text: "Their Stagger Resist reached 0. They can't act, and every Resistance counts double until they recover.",
    lesson: "stagger-panic",
    rule: "staggered",
  },
  panic: {
    kind: "panic",
    title: "Someone is Panicking",
    text: "Their Sanity hit its minimum. A d4 picks how they Panic, and it lasts until they recover.",
    lesson: "stagger-panic",
    rule: "panic",
  },
};

export function rulesTipsOn(game: GameDoc | undefined): boolean {
  return game?.settings?.rulesTips === true;
}

/** What happened between two snapshots of the table that a tip explains, in the order to show them. */
export function tipsBetween(prev: TableState | undefined, next: TableState | undefined): TipKind[] {
  if (!prev || !next) return [];
  const out = new Set<TipKind>();
  // A new combat counts from 0 again: then every resolution in it is new.
  const was = prev.combat?.fxSeq ?? 0;
  const before = (next.combat?.fxSeq ?? 0) < was ? 0 : was;
  for (const fx of next.combat?.fx ?? []) {
    if (fx.id <= before) continue;
    if (fx.targets && fx.targets.length > 1) out.add("mass");
    else if (fx.pageB) out.add("clash");
  }
  for (const [id, t] of Object.entries(next.tokens)) {
    const was = prev.tokens[id]?.status;
    if (t.status?.staggered && !was?.staggered) out.add("stagger");
    if (t.status?.panic && !was?.panic) out.add("panic");
  }
  return (["clash", "mass", "stagger", "panic"] as TipKind[]).filter((k) => out.has(k));
}

/** The first tip to show now: one that happened and this device hasn't shown yet. Never one while the setting is off. */
export function tipToShow(game: GameDoc | undefined, happened: TipKind[], seen: TipKind[]): RulesTipText | null {
  if (!rulesTipsOn(game)) return null;
  const k = happened.find((h) => !seen.includes(h));
  return k ? RULES_TIPS[k] : null;
}
