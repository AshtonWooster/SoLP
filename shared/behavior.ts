// How the Enemy autopilot (shared/autopilot.ts) plays one of the GM's characters: a preset, six
// traits, who it goes after first, and notes on its Pages. Saved on the character's template
// (NpcTemplate.behavior); a template without one plays Balanced. No imports, so the template
// cleaning in shared/ruleset.ts can use it without pulling in the combat engine.
//
// A placed copy can carry its own (Token.behavior: switched for one fight, or set by its encounter
// group), which wins over its template's. Every field is optional: missing means today's behaviour.
import { cleanCheck, type Check } from "./effects.ts";

export type BehaviorPreset = "balanced" | "aggressive" | "defensive" | "hunter" | "guardian" | "skirmisher" | "support" | "healer" | "berserker" | "flee";
/** The Health percent below which allies get its support Pages (Behavior.healBelow). */
export function healBelowOf(b: Behavior | undefined): number {
  return b?.healBelow ?? (b?.preset === "healer" ? 70 : 50);
}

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
  /** "When ... then ..." rules, checked every turn. */
  tactics?: Tactic[];
  /** 0 (gentle: often a lesser idea on purpose) to 10 (sharp: always its best). Missing: 10. */
  difficulty?: number;
  /** How much it likes giving each status Effect, by library id: 0 not at all, 1 a little, 3 a lot. Missing: 2 (normal). */
  likes?: Record<string, Like>;
  /** Goals read from its Passives (shared/autopilot.ts passiveGoals) that the GM turned off, by key. */
  ignoreGoals?: string[];
  /** What it can see: "walls" (default) only what walls and closed doors don't hide, "all" everything. */
  sight?: Sight;
  /** How far it can see, in tiles. Missing: no limit. */
  sightRange?: number;
  /** When it would rather run: below this percent of its Health, or once every leader on its side is down. */
  morale?: Morale;
  /** Its side's leader, for allies' morale. */
  leader?: boolean;
  /**
   * Allies at or below this percent of their Health get its healing and support Pages (Healer, Support,
   * or any preset when that's its best move). Missing: 70 for a Healer, 50 for the rest.
   */
  healBelow?: number;
  /** Lines the GM wrote for it to say, suggested at the right moment. */
  barks?: Bark[];
}

export type Like = 0 | 1 | 2 | 3;
export type Sight = "walls" | "all";
export interface Morale {
  below?: number;
  leaderFalls?: boolean;
}
export type BarkWhen = "start" | "knockOut" | "lowHealth" | "stagger" | "flee";
export interface Bark {
  when: BarkWhen;
  text: string;
}

/** What a tactic does when its checks pass. */
export type TacticDo =
  | { kind: "preset"; preset: BehaviorPreset }
  | { kind: "preferPage"; pageId: string }
  | { kind: "avoidPage"; pageId: string }
  | { kind: "priority"; priority: TargetPriority }
  | { kind: "clash" }
  | { kind: "unopposed" }
  | { kind: "helpAllies" }
  | { kind: "keepAway"; n: number }
  | { kind: "holdLight"; n: number };

export interface Tactic {
  /** The effect builder's checks: "my"/"me" is this character, "their"/"them" the target it's thinking about. */
  checks: Check[];
  do: TacticDo;
}

export const TACTIC_DOS: { value: TacticDo["kind"]; label: string; hint: string }[] = [
  { value: "preset", label: "play like", hint: "Switch to another preset while this holds" },
  { value: "preferPage", label: "prefer the Page", hint: "Pick this Page when it can" },
  { value: "avoidPage", label: "don't use the Page", hint: "Leave this Page in its hand" },
  { value: "priority", label: "go after", hint: "Change who it goes after first" },
  { value: "clash", label: "Clash whenever it can", hint: "Answer Pages instead of hitting Unopposed" },
  { value: "unopposed", label: "hit Unopposed whenever it can", hint: "Ignore their Pages and hit" },
  { value: "helpAllies", label: "help allies first", hint: "Revive, calm and use items on allies before attacking" },
  { value: "keepAway", label: "keep away from enemies", hint: "Stay at least this many tiles from them" },
  { value: "holdLight", label: "keep Light", hint: "Don't spend below this much Light" },
];

export const LIKES: { value: Like; label: string }[] = [
  { value: 0, label: "Not at all" },
  { value: 1, label: "A little" },
  { value: 2, label: "Normal" },
  { value: 3, label: "A lot" },
];

export const BARK_WHENS: { value: BarkWhen; label: string }[] = [
  { value: "start", label: "When the fight starts" },
  { value: "knockOut", label: "After it Knocks someone Out" },
  { value: "stagger", label: "After it Staggers someone" },
  { value: "lowHealth", label: "At low Health" },
  { value: "flee", label: "When it runs" },
];

/** At most this many of each, so a template stays small. */
export const MAX_TACTICS = 8;
export const MAX_BARKS = 12;

export const BEHAVIOR_PRESETS: { value: BehaviorPreset; label: string; hint: string; traits: Record<Trait, number>; priority: TargetPriority }[] = [
  { value: "balanced", label: "Balanced", hint: "Clashes when it's likely to win, otherwise hits the best target.", traits: { aggression: 5, caution: 5, focus: 5, loyalty: 5, thrift: 5, cruelty: 5 }, priority: "none" },
  { value: "aggressive", label: "Aggressive", hint: "Goes Unopposed whenever it can and spends Light freely.", traits: { aggression: 9, caution: 2, focus: 6, loyalty: 2, thrift: 2, cruelty: 6 }, priority: "none" },
  { value: "defensive", label: "Defensive", hint: "Clashes the Pages aimed at it and saves Light.", traits: { aggression: 3, caution: 9, focus: 4, loyalty: 5, thrift: 7, cruelty: 3 }, priority: "mostDangerous" },
  { value: "hunter", label: "Hunter", hint: "Goes after the weakest target for Knock Outs and Staggers.", traits: { aggression: 7, caution: 4, focus: 9, loyalty: 2, thrift: 4, cruelty: 9 }, priority: "lowestHealth" },
  { value: "guardian", label: "Guardian", hint: "Clashes the Pages aimed at its allies.", traits: { aggression: 4, caution: 6, focus: 4, loyalty: 10, thrift: 5, cruelty: 3 }, priority: "mostDangerous" },
  { value: "skirmisher", label: "Skirmisher", hint: "Keeps at the edge of its range and avoids getting caught.", traits: { aggression: 6, caution: 8, focus: 5, loyalty: 3, thrift: 5, cruelty: 5 }, priority: "nearest" },
  { value: "support", label: "Support", hint: "Heals and helps allies before it attacks.", traits: { aggression: 3, caution: 6, focus: 3, loyalty: 9, thrift: 4, cruelty: 3 }, priority: "none" },
  { value: "healer", label: "Healer", hint: "Keeps its allies standing: heals, shields and cleanses them first, and attacks only when nobody needs it.", traits: { aggression: 2, caution: 6, focus: 3, loyalty: 10, thrift: 4, cruelty: 2 }, priority: "none" },
  { value: "berserker", label: "Berserker", hint: "Biggest hit every time, whatever it costs.", traits: { aggression: 10, caution: 0, focus: 7, loyalty: 0, thrift: 0, cruelty: 7 }, priority: "none" },
  { value: "flee", label: "Flee", hint: "Runs from its enemies; fights only when cornered.", traits: { aggression: 1, caution: 10, focus: 3, loyalty: 3, thrift: 8, cruelty: 1 }, priority: "nearest" },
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
  if (Array.isArray(r.tactics)) {
    const tactics = r.tactics.map(cleanTactic).filter((t): t is Tactic => !!t).slice(0, MAX_TACTICS);
    if (tactics.length) out.tactics = tactics;
  }
  if (typeof r.difficulty === "number" && Number.isFinite(r.difficulty)) {
    const d = Math.max(0, Math.min(10, Math.round(r.difficulty)));
    if (d < 10) out.difficulty = d;
  }
  if (r.likes && typeof r.likes === "object") {
    const likes = Object.fromEntries(
      Object.entries(r.likes as Record<string, unknown>)
        .filter(([id, v]) => id && id.length <= 80 && (v === 0 || v === 1 || v === 3))
        .slice(0, 40),
    ) as Record<string, Like>;
    if (Object.keys(likes).length) out.likes = likes;
  }
  if (Array.isArray(r.ignoreGoals)) {
    const ig = [...new Set(r.ignoreGoals.filter((x): x is string => typeof x === "string" && !!x && x.length <= 120))].slice(0, 30);
    if (ig.length) out.ignoreGoals = ig;
  }
  if (r.sight === "all") out.sight = "all";
  if (typeof r.sightRange === "number" && r.sightRange >= 1) out.sightRange = Math.min(99, Math.round(r.sightRange));
  if (r.morale && typeof r.morale === "object") {
    const m = r.morale as Record<string, unknown>;
    const morale: Morale = {};
    if (typeof m.below === "number" && m.below > 0) morale.below = Math.min(100, Math.round(m.below));
    if (m.leaderFalls === true) morale.leaderFalls = true;
    if (Object.keys(morale).length) out.morale = morale;
  }
  if (r.leader === true) out.leader = true;
  if (typeof r.healBelow === "number" && Number.isFinite(r.healBelow)) out.healBelow = Math.max(5, Math.min(100, Math.round(r.healBelow)));
  if (Array.isArray(r.barks)) {
    const whens = BARK_WHENS.map((b) => b.value);
    const barks = r.barks
      .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
      .map((b) => ({ when: b.when as BarkWhen, text: String(b.text ?? "").trim().slice(0, 140) }))
      // An empty line stays while the GM is still writing it; it's never offered.
      .filter((b) => whens.includes(b.when))
      .slice(0, MAX_BARKS);
    if (barks.length) out.barks = barks;
  }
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


function cleanTactic(raw: unknown): Tactic | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const checks = (Array.isArray(r.checks) ? r.checks : []).slice(0, 4).map(cleanCheck);
  const d = (r.do && typeof r.do === "object" ? r.do : {}) as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === "string" && v && v.length <= 80 ? v : undefined);
  const n = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : dflt);
  let act: TacticDo | undefined;
  switch (d.kind) {
    case "preset":
      act = { kind: "preset", preset: PRESET_KEYS.includes(d.preset as BehaviorPreset) ? (d.preset as BehaviorPreset) : "berserker" };
      break;
    case "preferPage":
    case "avoidPage": {
      const pageId = id(d.pageId);
      act = pageId ? { kind: d.kind, pageId } : undefined;
      break;
    }
    case "priority":
      act = { kind: "priority", priority: PRIORITY_KEYS.includes(d.priority as TargetPriority) ? (d.priority as TargetPriority) : "lowestHealth" };
      break;
    case "clash":
    case "unopposed":
    case "helpAllies":
      act = { kind: d.kind };
      break;
    case "keepAway":
      act = { kind: "keepAway", n: n(d.n, 1, 20, 3) };
      break;
    case "holdLight":
      act = { kind: "holdLight", n: n(d.n, 1, 20, 2) };
      break;
  }
  return act ? { checks, do: act } : undefined;
}

/** A behaviour with another on top: the placed copy's own (one fight, or its encounter group) over its template's. */
export function behaviorFor(own: Behavior | undefined, template: Behavior | undefined): Behavior | undefined {
  return own ?? template;
}

/** How often (0 to 1) it takes a lesser idea on purpose. */
export const blunderRate = (b: Behavior | undefined) => (10 - (b?.difficulty ?? 10)) * 0.05;

/**
 * An encounter group's behaviour on top of its template's: what the group sets wins; a different
 * preset brings its own traits and target priority, so the template's tweaks to the old one go.
 */
export function mergeBehavior(template: Behavior | undefined, over: Behavior | undefined): Behavior | undefined {
  if (!over) return template;
  if (!template) return over;
  const switched = over.preset !== template.preset;
  const out: Behavior = { ...template, ...over };
  if (switched && !over.traits) delete out.traits;
  if (switched && !over.priority) delete out.priority;
  return out;
}
