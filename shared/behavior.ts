// How the Enemy autopilot (shared/autopilot.ts) plays one of the GM's characters: a preset, six
// traits, who it goes after first, and notes on its Pages. Saved on the character's template
// (NpcTemplate.behavior); a template without one plays Balanced. No imports, so the template
// cleaning in shared/ruleset.ts can use it without pulling in the combat engine.

export type BehaviorPreset = "balanced" | "aggressive" | "defensive" | "hunter" | "guardian" | "skirmisher" | "support" | "berserker";
export type Trait = "aggression" | "caution" | "focus" | "loyalty" | "thrift" | "cruelty";
export type TargetPriority = "none" | "lowestHealth" | "lowestStagger" | "mostDangerous" | "nearest";
/** A nudge on one of the character's Pages. */
export type PageHint = "opener" | "finisher" | "defensive" | "emergency" | "never";

export interface Behavior {
  preset: BehaviorPreset;
  /** 0 to 10 each; missing ones come from the preset. */
  traits?: Partial<Record<Trait, number>>;
  /** Who it goes after first. Missing: the preset's. */
  priority?: TargetPriority;
  /** Leave Knocked Out characters alone. Missing: yes. */
  avoidDown?: boolean;
  /** By Page id. */
  pageHints?: Record<string, PageHint>;
}

export const BEHAVIOR_PRESETS: { value: BehaviorPreset; label: string; hint: string; traits: Record<Trait, number>; priority: TargetPriority }[] = [
  { value: "balanced", label: "Balanced", hint: "Clashes when it's likely to win, otherwise hits the best target.", traits: { aggression: 5, caution: 5, focus: 5, loyalty: 5, thrift: 5, cruelty: 5 }, priority: "none" },
  { value: "aggressive", label: "Aggressive", hint: "Goes Unopposed whenever it can and spends Light freely.", traits: { aggression: 9, caution: 2, focus: 6, loyalty: 2, thrift: 2, cruelty: 6 }, priority: "none" },
  { value: "defensive", label: "Defensive", hint: "Clashes the Pages aimed at it and saves Light.", traits: { aggression: 3, caution: 9, focus: 4, loyalty: 5, thrift: 7, cruelty: 3 }, priority: "mostDangerous" },
  { value: "hunter", label: "Hunter", hint: "Goes after the weakest target for Knock Outs and Staggers.", traits: { aggression: 7, caution: 4, focus: 9, loyalty: 2, thrift: 4, cruelty: 9 }, priority: "lowestHealth" },
  { value: "guardian", label: "Guardian", hint: "Clashes the Pages aimed at its allies.", traits: { aggression: 4, caution: 6, focus: 4, loyalty: 10, thrift: 5, cruelty: 3 }, priority: "mostDangerous" },
  { value: "skirmisher", label: "Skirmisher", hint: "Keeps at the edge of its range and avoids getting caught.", traits: { aggression: 6, caution: 8, focus: 5, loyalty: 3, thrift: 5, cruelty: 5 }, priority: "nearest" },
  { value: "support", label: "Support", hint: "Heals and helps allies before it attacks.", traits: { aggression: 3, caution: 6, focus: 3, loyalty: 9, thrift: 4, cruelty: 3 }, priority: "none" },
  { value: "berserker", label: "Berserker", hint: "Biggest hit every time, whatever it costs.", traits: { aggression: 10, caution: 0, focus: 7, loyalty: 0, thrift: 0, cruelty: 7 }, priority: "none" },
];

export const TRAITS: { value: Trait; label: string; low: string; high: string }[] = [
  { value: "aggression", label: "Aggression", low: "Defends", high: "Attacks" },
  { value: "caution", label: "Caution", low: "Reckless", high: "Careful" },
  { value: "focus", label: "Focus", low: "Spreads hits", high: "Piles on one" },
  { value: "loyalty", label: "Loyalty", low: "Selfish", high: "Protects allies" },
  { value: "thrift", label: "Thrift", low: "Spends Light", high: "Saves Light" },
  { value: "cruelty", label: "Cruelty", low: "Raw damage", high: "Knock Outs, Staggers, statuses" },
];

export const TARGET_PRIORITIES: { value: TargetPriority; label: string }[] = [
  { value: "none", label: "Whoever's best to hit" },
  { value: "lowestHealth", label: "Lowest Health" },
  { value: "lowestStagger", label: "Lowest Stagger Resist" },
  { value: "mostDangerous", label: "Most dangerous to us" },
  { value: "nearest", label: "Nearest" },
];

export const PAGE_HINTS: { value: PageHint; label: string; hint: string }[] = [
  { value: "opener", label: "Opener", hint: "Early in the fight, on a healthy target" },
  { value: "finisher", label: "Finisher", hint: "On a target at low Health" },
  { value: "defensive", label: "Defensive", hint: "To Clash a Page aimed at us" },
  { value: "emergency", label: "Emergency", hint: "Only when this character is at low Health" },
  { value: "never", label: "Never", hint: "The autopilot never suggests it" },
];

const PRESET_KEYS = BEHAVIOR_PRESETS.map((p) => p.value);
const TRAIT_KEYS = TRAITS.map((t) => t.value);
const PRIORITY_KEYS = TARGET_PRIORITIES.map((p) => p.value);
const HINT_KEYS = PAGE_HINTS.map((h) => h.value);

/** A character's behaviour as saved, cleaned: anything unknown is dropped. Undefined when there's nothing to keep. */
export function cleanBehavior(raw: unknown): Behavior | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const preset = PRESET_KEYS.includes(r.preset as BehaviorPreset) ? (r.preset as BehaviorPreset) : "balanced";
  const out: Behavior = { preset };
  if (r.traits && typeof r.traits === "object") {
    const traits: Partial<Record<Trait, number>> = {};
    for (const k of TRAIT_KEYS) {
      const v = (r.traits as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v)) traits[k] = Math.max(0, Math.min(10, Math.round(v)));
    }
    if (Object.keys(traits).length) out.traits = traits;
  }
  if (PRIORITY_KEYS.includes(r.priority as TargetPriority)) out.priority = r.priority as TargetPriority;
  if (r.avoidDown === false) out.avoidDown = false;
  if (r.pageHints && typeof r.pageHints === "object") {
    const hints = Object.fromEntries(
      Object.entries(r.pageHints as Record<string, unknown>)
        .filter(([id, h]) => id && HINT_KEYS.includes(h as PageHint))
        .slice(0, 60),
    ) as Record<string, PageHint>;
    if (Object.keys(hints).length) out.pageHints = hints;
  }
  return out;
}

/** The traits a behaviour plays with: the preset's, with the GM's own on top. */
export function traitsOf(b: Behavior | undefined): Record<Trait, number> {
  const preset = BEHAVIOR_PRESETS.find((p) => p.value === b?.preset) ?? BEHAVIOR_PRESETS[0];
  return { ...preset.traits, ...(b?.traits ?? {}) };
}

export function priorityOf(b: Behavior | undefined): TargetPriority {
  return b?.priority ?? (BEHAVIOR_PRESETS.find((p) => p.value === b?.preset) ?? BEHAVIOR_PRESETS[0]).priority;
}

