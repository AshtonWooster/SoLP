// What an effect library entry is about, read from its rules: the statuses it gives, pays off or
// guards against, when it fires, what it does and which resources it touches. Lists of Passives,
// Proficiencies and Dice effects filter and group by these, so nobody has to tag anything by hand,
// and it all runs on the library every screen already holds: no extra reads.
//
// A GM can add to it: build tags ("Pyromancer") and statuses picked by hand (statusTags), which also
// travel with an entry to the Workshop. Words-only entries (no rules) get their statuses from their
// text when the GM hasn't picked any.

import type { Action, Amount, Check, EffectDef, EffectKind, Rule, When } from "./effects.ts";

/** What an entry does with a status. */
export type StatusRole = "gives" | "paysOff" | "guards";

export const STATUS_ROLES: { value: StatusRole; label: string; hint: string }[] = [
  { value: "gives", label: "Gives", hint: "Puts it on someone (you or them)" },
  { value: "paysOff", label: "Pays off", hint: "Better when someone has it: counts it, sets it off or keeps it" },
  { value: "guards", label: "Guards", hint: "Resists, removes or holds it back" },
];

/** Groups of When, for filtering and grouping long lists. */
export type WhenFamily = "clashing" | "hitting" | "beingHit" | "turn" | "status" | "stagger" | "nearby" | "always";

export const WHEN_FAMILIES: { value: WhenFamily; label: string; heading: string }[] = [
  { value: "clashing", label: "Clashing", heading: "When I use a Page or Clash" },
  { value: "hitting", label: "Hitting", heading: "When I hit" },
  { value: "beingHit", label: "Being hit", heading: "When I'm hit" },
  { value: "turn", label: "Turn & round", heading: "Start and end of turns and rounds" },
  { value: "status", label: "Status changes", heading: "When an Effect triggers or changes" },
  { value: "stagger", label: "Stagger, Panic & recovery", heading: "Stagger, Panic, Knock Outs and recovery" },
  { value: "nearby", label: "Nearby", heading: "When something happens near me" },
  { value: "always", label: "Always on", heading: "Always on (no trigger)" },
];

const WHEN_FAMILY: Record<When, WhenFamily> = {
  speed: "clashing",
  use: "clashing",
  roll: "clashing",
  theyRoll: "clashing",
  rolled: "clashing",
  rollMax: "clashing",
  clashWin: "clashing",
  clashLose: "clashing",
  hit: "hitting",
  knockOut: "hitting",
  wasHit: "beingHit",
  takingHit: "beingHit",
  takingDamage: "beingHit",
  combatStart: "turn",
  combatEnd: "turn",
  roundStart: "turn",
  roundEnd: "turn",
  turnStart: "turn",
  turnEnd: "turn",
  discard: "turn",
  effectFires: "status",
  effectFiresOnThem: "status",
  gained: "status",
  gave: "status",
  lost: "status",
  staggered: "stagger",
  panic: "stagger",
  someoneDown: "stagger",
  recovered: "stagger",
  healed: "stagger",
  nearby: "nearby",
  always: "always",
};

/** The family a When belongs to. */
export const whenFamily = (w: When): WhenFamily => WHEN_FAMILY[w] ?? "turn";

/** Groups of what an entry does. */
export type DoesFamily = "damage" | "defense" | "healing" | "power" | "lightCards" | "movement" | "speed" | "statuses" | "control";

export const DOES_FAMILIES: { value: DoesFamily; label: string }[] = [
  { value: "damage", label: "Damage" },
  { value: "defense", label: "Defense" },
  { value: "healing", label: "Healing" },
  { value: "power", label: "Power & dice" },
  { value: "lightCards", label: "Light & Pages" },
  { value: "movement", label: "Movement" },
  { value: "speed", label: "Speed Dice" },
  { value: "statuses", label: "Status effects" },
  { value: "control", label: "Control" },
];

const DOES: Partial<Record<Action["kind"], DoesFamily>> = {
  damage: "damage",
  staggerDamage: "damage",
  extraDamage: "damage",
  healthDamage: "damage",
  staggerHit: "damage",
  loseSanity: "damage",
  moreStaggerTaken: "damage",
  increaseDamage: "damage",
  reduceDamage: "defense",
  shield: "defense",
  lessHealthDamage: "defense",
  lessStaggerHit: "defense",
  lessStaggerTaken: "defense",
  resist: "defense",
  counterDie: "defense",
  heal: "healing",
  recoverStagger: "healing",
  gainSanity: "healing",
  unpanic: "healing",
  addPower: "power",
  lowerPower: "power",
  raiseMax: "power",
  lowerMax: "power",
  advantage: "power",
  disadvantage: "power",
  raiseMin: "power",
  lowerMin: "power",
  rollMax: "power",
  rerollMin: "power",
  pagePower: "power",
  pageLowerPower: "power",
  pageRaiseMax: "power",
  pageLowerMax: "power",
  pageRaiseMin: "power",
  pageLowerMin: "power",
  ignorePower: "power",
  gainLight: "lightCards",
  loseLight: "lightCards",
  draw: "lightCards",
  drawTo: "lightCards",
  discard: "lightCards",
  addPage: "lightCards",
  costDown: "lightCards",
  gainMovement: "movement",
  loseMovement: "movement",
  push: "movement",
  pull: "movement",
  speedDice: "speed",
  loseSpeedDice: "speed",
  give: "statuses",
  take: "statuses",
  clear: "statuses",
  activate: "statuses",
  giveRandom: "statuses",
  cancelNext: "statuses",
  gainStacks: "statuses",
  loseStacks: "statuses",
  skipTurn: "control",
};

/** The resources an entry spends, gives or reads. */
export type Resource = "health" | "stagger" | "sanity" | "light" | "speed" | "pages";

export const RESOURCES: { value: Resource; label: string }[] = [
  { value: "health", label: "Health" },
  { value: "stagger", label: "Stagger" },
  { value: "sanity", label: "Sanity" },
  { value: "light", label: "Light" },
  { value: "speed", label: "Speed" },
  { value: "pages", label: "Pages in hand" },
];

const ACTION_RESOURCE: Partial<Record<Action["kind"], Resource>> = {
  damage: "health",
  heal: "health",
  healthDamage: "health",
  lessHealthDamage: "health",
  extraDamage: "health",
  increaseDamage: "health",
  reduceDamage: "health",
  staggerDamage: "stagger",
  recoverStagger: "stagger",
  staggerHit: "stagger",
  lessStaggerHit: "stagger",
  lessStaggerTaken: "stagger",
  moreStaggerTaken: "stagger",
  gainSanity: "sanity",
  loseSanity: "sanity",
  unpanic: "sanity",
  gainLight: "light",
  loseLight: "light",
  costDown: "light",
  speedDice: "speed",
  loseSpeedDice: "speed",
  draw: "pages",
  drawTo: "pages",
  discard: "pages",
  addPage: "pages",
};

const WHEN_RESOURCE: Partial<Record<When, Resource>> = { healed: "health", staggered: "stagger", recovered: "stagger", panic: "sanity", speed: "speed", discard: "pages" };

/** One status an entry is about, and how. `guessed`: found in its words only (no rules, nothing picked by hand). */
export interface StatusFacet {
  roles: StatusRole[];
  guessed?: boolean;
}

/** Everything a list can filter an entry by. */
export interface Facets {
  /** By status library id. */
  statuses: Record<string, StatusFacet>;
  when: WhenFamily[];
  does: DoesFamily[];
  resources: Resource[];
  /** The GM's build tags, as written. */
  tags: string[];
  automated: boolean;
}

/** At most this many build tags or hand-picked statuses on one entry. */
export const MAX_BUILD_TAGS = 8;
export const MAX_STATUS_TAGS = 8;
const TAG_LENGTH = 30;

/** Build tags made safe: trimmed, single-spaced, no repeats (case ignored), a few of them. */
export function cleanBuildTags(raw: unknown): string[] {
  const out: string[] = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    const tag = String(t ?? "").replace(/\s+/g, " ").trim().slice(0, TAG_LENGTH);
    if (tag && !out.some((x) => x.toLowerCase() === tag.toLowerCase())) out.push(tag);
    if (out.length >= MAX_BUILD_TAGS) break;
  }
  return out;
}

/** Hand-picked statuses made safe: a known role, one entry per status and role. */
export function cleanStatusTags(raw: unknown): { effectId: string; role: StatusRole }[] {
  const out: { effectId: string; role: StatusRole }[] = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    const effectId = typeof t?.effectId === "string" ? t.effectId.slice(0, 80) : "";
    const role = STATUS_ROLES.some((r) => r.value === t?.role) ? (t.role as StatusRole) : undefined;
    if (effectId && role && !out.some((x) => x.effectId === effectId && x.role === role)) out.push({ effectId, role });
    if (out.length >= MAX_STATUS_TAGS) break;
  }
  return out;
}

const add = <T>(list: T[], v: T) => void (list.includes(v) || list.push(v));

/** The status library entries, for reading names in text. */
const statusesOf = (library: Record<string, EffectDef>) => Object.entries(library).filter(([, d]) => d.kind === "status" && d.name.trim());

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The statuses named in some words, and a guess at the role from the words around each: "give",
 * "inflict" or "gain" before it reads as Gives; "remove", "resist" or "immune" as Guards; anything else
 * as Pays off. Only for words-only entries, so a wrong guess costs little.
 */
export function statusesInText(text: string, library: Record<string, EffectDef>): Record<string, StatusRole> {
  const out: Record<string, StatusRole> = {};
  if (!text.trim()) return out;
  const sentences = text.split(/(?<=[.!?;\n])/);
  for (const [id, d] of statusesOf(library)) {
    const re = new RegExp(`(^|[^\\p{L}])${escape(d.name.trim())}(?=$|[^\\p{L}])`, "iu");
    for (const s of sentences) {
      if (!re.test(s)) continue;
      const role: StatusRole = /\b(remove|removes|clear|clears|resist|resists|immune|immunity|cleanse|cleanses|negate|negates|prevent|prevents)\b/i.test(s)
        ? "guards"
        : /\b(give|gives|inflict|inflicts|apply|applies|gain|gains|add|adds)\b/i.test(s)
          ? "gives"
          : "paysOff";
      out[id] = out[id] === "gives" || role === "gives" ? "gives" : role;
      if (role === "gives") break;
    }
  }
  return out;
}

/** Reads one entry. `library` names its statuses; `selfId` is the entry's own id (a status reading its own stacks isn't "about" itself). */
export function effectFacets(def: EffectDef, library: Record<string, EffectDef>, selfId?: string): Facets {
  const statuses: Record<string, StatusFacet> = {};
  const when: WhenFamily[] = [];
  const does: DoesFamily[] = [];
  const resources: Resource[] = [];
  const role = (id: string | undefined, r: StatusRole) => {
    if (!id || id === selfId || id === "self") return;
    const s = (statuses[id] ??= { roles: [] });
    add(s.roles, r);
  };
  const amount = (a: Amount | undefined) => {
    if (!a) return;
    if ((a.kind === "effectStacks" || a.kind === "rolls") && a.effectId) role(a.effectId, "paysOff");
    if (a.kind === "healthLost" || a.kind === "maxHealth") add(resources, "health");
    if (a.kind === "maxStagger") add(resources, "stagger");
    if (a.kind === "percent") add(resources, a.gauge === "stagger" ? "stagger" : a.gauge === "sanity" ? "sanity" : "health");
    if (a.kind === "speed" || a.kind === "speedDiff") add(resources, "speed");
  };
  const check = (c: Check) => {
    if ((c.kind === "effect" || c.kind === "damage") && c.effectId) role(c.effectId, "paysOff");
    if (c.kind === "health") add(resources, c.gauge === "stagger" ? "stagger" : c.gauge === "sanity" ? "sanity" : "health");
    if (c.kind === "sanity") add(resources, "sanity");
    if (c.kind === "light") add(resources, "light");
    if (c.kind === "speed") add(resources, "speed");
    if (c.kind === "hand") add(resources, "pages");
    amount(c.amount);
  };
  const action = (a: Action) => {
    const fam = DOES[a.kind];
    // Damage to myself is a price, not what the entry is for.
    if (fam && !(fam === "damage" && (a.kind === "damage" || a.kind === "staggerDamage" || a.kind === "loseSanity") && (a.target?.who ?? "me") === "me")) add(does, fam);
    const res = ACTION_RESOURCE[a.kind];
    if (res) add(resources, res);
    if (a.kind === "give") role(a.effectId, "gives");
    if (a.kind === "giveRandom") for (const id of a.effectIds ?? []) role(id, "gives");
    if (a.kind === "activate") role(a.effectId, "paysOff");
    if (a.kind === "take" || a.kind === "clear") role(a.effectId, "guards");
    if (a.kind === "cancelNext") for (const id of a.effectIds ?? []) role(id, "guards");
    amount(a.amount);
    amount(a.countBy);
    for (const ch of a.choices ?? []) for (const x of ch.actions ?? []) action(x);
  };
  const rule = (r: Rule) => {
    add(when, whenFamily(r.when));
    const wr = WHEN_RESOURCE[r.when];
    if (wr) add(resources, wr);
    if (r.effectId && (r.when === "effectFires" || r.when === "effectFiresOnThem" || r.when === "gained" || r.when === "gave" || r.when === "lost")) role(r.effectId, "paysOff");
    if (r.near && (r.near.event === "effect" || r.near.event === "gains")) role(r.effectId, "paysOff");
    r.checks.forEach(check);
    r.actions.forEach(action);
  };
  def.rules.forEach(rule);
  if (def.holds) role(def.holds, "paysOff");
  if (def.cap?.effectId) role(def.cap.effectId, "paysOff");
  if (def.reach) add(does, "movement");
  if (def.kind !== "status" && def.rules.length === 0) add(when, "always");

  const picked = def.statusTags ?? [];
  for (const t of picked) role(t.effectId, t.role);
  // Words-only, with nothing picked by hand: read the statuses from its words.
  if (def.rules.length === 0 && picked.length === 0 && !def.holds && !def.cap) {
    for (const [id, r] of Object.entries(statusesInText(`${def.note ?? ""}`, library))) {
      if (id === selfId) continue;
      statuses[id] = { roles: [r], guessed: true };
    }
  }
  return { statuses, when, does, resources, tags: def.tags ?? [], automated: def.rules.length > 0 };
}

/** Facets for a whole library, by id, worked out once per library change. */
export function libraryFacets(library: Record<string, EffectDef>): Record<string, Facets> {
  return Object.fromEntries(Object.entries(library).map(([id, d]) => [id, effectFacets(d, library, id)]));
}

/** A list's filters. Empty lists mean "any". Within one group any option matches (OR); groups AND. */
export interface FacetFilter {
  text: string;
  statuses: string[];
  /** With statuses: only entries that do this with them. Missing: any role. */
  role?: StatusRole;
  when: WhenFamily[];
  does: DoesFamily[];
  resources: Resource[];
  tags: string[];
  /** Passive Cost buckets: "neg", "0", "1", "2", "3+". */
  costs: string[];
  /** Passives: at most this Passive Cost (what's left of a budget). Missing: any. */
  maxCost?: number;
  automatedOnly?: boolean;
  pinnedOnly?: boolean;
}

export const emptyFacetFilter = (): FacetFilter => ({ text: "", statuses: [], when: [], does: [], resources: [], tags: [], costs: [] });

/** How many of a filter's groups are set (the search words not included). */
export function filterCount(f: FacetFilter): number {
  return [f.statuses, f.when, f.does, f.resources, f.tags, f.costs].filter((x) => x.length > 0).length + (f.maxCost !== undefined ? 1 : 0) + (f.automatedOnly ? 1 : 0) + (f.pinnedOnly ? 1 : 0);
}

export const COST_BUCKETS = [
  { value: "neg", label: "Negative" },
  { value: "0", label: "0" },
  { value: "1", label: "1" },
  { value: "2", label: "2" },
  { value: "3+", label: "3+" },
] as const;

export function costBucket(cost: number | undefined): string {
  const c = cost ?? 0;
  return c < 0 ? "neg" : c >= 3 ? "3+" : String(c);
}

/** Whether an entry matches a status filter: any of the statuses, in the role asked for. */
export function matchesStatuses(f: Facets, statuses: string[], role?: StatusRole): boolean {
  if (!statuses.length) return true;
  return statuses.some((id) => {
    const s = f.statuses[id];
    return !!s && (!role || s.roles.includes(role));
  });
}

/**
 * Whether an entry passes a filter. `text` searches its name, its words and its rules as a sentence
 * (`described`), so "burn" finds Passives that only mention Burn in their rules.
 */
export function matchesFacets(def: EffectDef, f: Facets, filter: FacetFilter, opts: { described?: string; pinned?: boolean } = {}): boolean {
  const words = filter.text.trim().toLowerCase();
  if (words && !`${def.name} ${def.note ?? ""} ${opts.described ?? ""} ${f.tags.join(" ")}`.toLowerCase().includes(words)) return false;
  if (!matchesStatuses(f, filter.statuses, filter.role)) return false;
  if (filter.when.length && !filter.when.some((w) => f.when.includes(w))) return false;
  if (filter.does.length && !filter.does.some((d) => f.does.includes(d))) return false;
  if (filter.resources.length && !filter.resources.some((r) => f.resources.includes(r))) return false;
  if (filter.tags.length && !filter.tags.some((t) => f.tags.some((x) => x.toLowerCase() === t.toLowerCase()))) return false;
  if (filter.costs.length && (def.kind !== "passive" || !filter.costs.includes(costBucket(def.cost)))) return false;
  if (filter.automatedOnly && !f.automated) return false;
  if (filter.pinnedOnly && !opts.pinned) return false;
  return true;
}

/** Whether an entry is over the Cost left (Negative Passives never are). */
export const overBudget = (def: EffectDef, maxCost: number | undefined) => maxCost !== undefined && def.kind === "passive" && (def.cost ?? 0) > maxCost;

/** How many entries would match each option of a group if it were picked, with the rest of the filter as it is. */
export function facetCounts<K extends string>(
  entries: [string, EffectDef, Facets][],
  filter: FacetFilter,
  group: "statuses" | "when" | "does" | "resources" | "tags" | "costs",
  keysOf: (def: EffectDef, f: Facets) => K[],
  opts: { described?: (id: string) => string; pinned?: (id: string) => boolean } = {},
): Record<string, number> {
  const without: FacetFilter = { ...filter, [group]: [] };
  const out: Record<string, number> = {};
  for (const [id, def, f] of entries) {
    if (!matchesFacets(def, f, without, { described: opts.described?.(id), pinned: opts.pinned?.(id) })) continue;
    for (const k of keysOf(def, f)) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** The statuses an entry is about in a role (or any role), for counting. */
export const statusKeys = (f: Facets, role?: StatusRole) => Object.entries(f.statuses).filter(([, s]) => !role || s.roles.includes(role)).map(([id]) => id);

/** What a list can be grouped by. */
export type GroupBy = "when" | "status" | "slot" | "cost" | "none";

export const GROUP_BYS: { value: GroupBy; label: string }[] = [
  { value: "when", label: "When" },
  { value: "status", label: "Status" },
  { value: "slot", label: "Slot" },
  { value: "cost", label: "Cost" },
  { value: "none", label: "None" },
];

/**
 * A list split into groups. An entry with several Whens or statuses sits in each of its groups; the
 * groups come in a fixed order (When families, slots, costs) or by size (statuses).
 */
export function groupEntries<T extends [string, EffectDef, Facets]>(entries: T[], by: GroupBy, library: Record<string, EffectDef>): { key: string; label: string; items: T[] }[] {
  if (by === "none") return [{ key: "all", label: "", items: entries }];
  const groups = new Map<string, { key: string; label: string; items: T[] }>();
  const put = (key: string, label: string, e: T) => {
    const g = groups.get(key) ?? { key, label, items: [] };
    g.items.push(e);
    groups.set(key, g);
  };
  for (const e of entries) {
    const [, def, f] = e;
    if (by === "when") for (const w of f.when.length ? f.when : (["always"] as WhenFamily[])) put(w, WHEN_FAMILIES.find((x) => x.value === w)!.heading, e);
    if (by === "status") {
      const ids = Object.keys(f.statuses);
      if (!ids.length) put("~none", "No status effect", e);
      for (const id of ids) put(id, library[id]?.name || "Unknown Effect", e);
    }
    if (by === "slot") put(def.slot ?? "~any", def.kind !== "passive" ? "—" : def.slot ? `${def.slot[0].toUpperCase()}${def.slot.slice(1)} Passives` : "Any gear", e);
    if (by === "cost") put(costBucket(def.cost), `Cost ${COST_BUCKETS.find((c) => c.value === costBucket(def.cost))!.label}`, e);
  }
  const order: string[] =
    by === "when" ? WHEN_FAMILIES.map((w) => w.value) : by === "slot" ? ["augment", "weapon", "armor", "~any"] : by === "cost" ? COST_BUCKETS.map((c) => c.value) : [];
  return [...groups.values()].sort((a, b) =>
    order.length ? order.indexOf(a.key) - order.indexOf(b.key) : a.key === "~none" ? 1 : b.key === "~none" ? -1 : b.items.length - a.items.length || a.label.localeCompare(b.label),
  );
}

// ---- Teasers: entries the GM hid, as players may know of them ----

/** One hidden entry, as players see it: what kind it is and which statuses it's about. No name, no words. */
export interface Teaser {
  k: EffectKind;
  slot?: "augment" | "weapon" | "armor";
  /** Status id → roles, as letters: g gives, p pays off, d guards. */
  s: Record<string, string>;
}

/** The most teasers kept: a game with more hidden entries teases the first ones. */
export const MAX_TEASERS = 300;
const ROLE_LETTER: Record<StatusRole, string> = { gives: "g", paysOff: "p", guards: "d" };
const LETTER_ROLE: Record<string, StatusRole> = { g: "gives", p: "paysOff", d: "guards" };

/**
 * Teasers for the entries the GM hid (`hidden` ids), about statuses players can see. Only entries
 * about a status are teased: anything else would be a blank card. Sorted so the same library always
 * makes the same list (the GM's screen writes it only when it changes).
 */
export function teasersOf(library: Record<string, EffectDef>, hidden: Set<string>, facets: Record<string, Facets> = libraryFacets(library)): Teaser[] {
  const out: Teaser[] = [];
  for (const id of [...hidden].sort()) {
    const d = library[id];
    if (!d || d.kind === "status") continue;
    const s: Record<string, string> = {};
    for (const [sid, st] of Object.entries(facets[id]?.statuses ?? {})) {
      if (hidden.has(sid) || !library[sid]) continue;
      s[sid] = st.roles.map((r) => ROLE_LETTER[r]).join("");
    }
    if (!Object.keys(s).length) continue;
    out.push({ k: d.kind, ...(d.kind === "passive" && d.slot ? { slot: d.slot } : {}), s });
    if (out.length >= MAX_TEASERS) break;
  }
  return out;
}

/** A teaser's roles with one status. */
export const teaserRoles = (t: Teaser, statusId: string): StatusRole[] => [...(t.s[statusId] ?? "")].map((c) => LETTER_ROLE[c]).filter(Boolean);

/** Teasers made safe (they come from a document anyone in the game can read). */
export function cleanTeasers(raw: unknown): Teaser[] {
  const out: Teaser[] = [];
  for (const t of Array.isArray(raw) ? raw.slice(0, MAX_TEASERS) : []) {
    if (!t || typeof t !== "object") continue;
    const k = ["passive", "proficiency", "die"].includes(t.k) ? (t.k as EffectKind) : undefined;
    if (!k) continue;
    const s: Record<string, string> = {};
    for (const [id, v] of Object.entries(t.s && typeof t.s === "object" ? t.s : {})) if (typeof v === "string" && /^[gpd]{1,3}$/.test(v)) s[id.slice(0, 80)] = v;
    out.push({ k, ...(k === "passive" && ["augment", "weapon", "armor"].includes(t.slot) ? { slot: t.slot } : {}), s });
  }
  return out;
}

// ---- Workshop: what a set of effects holds, for its listing page ----

/** Build tags across a set of entries, most used first. */
export function tagCounts(defs: EffectDef[]): { tag: string; n: number }[] {
  const counts = new Map<string, { tag: string; n: number }>();
  for (const d of defs)
    for (const t of d.tags ?? []) {
      const k = t.toLowerCase();
      const c = counts.get(k) ?? { tag: t, n: 0 };
      c.n++;
      counts.set(k, c);
    }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
}
