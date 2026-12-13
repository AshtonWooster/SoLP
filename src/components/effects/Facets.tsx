// Filters for long lists of library entries (shared/facets.ts): the Passive picker, the Effects page
// and the status lens share these pieces, so a filter reads the same everywhere. All of it runs on the
// library a screen already holds; pins live in this browser only (localStorage), so nothing here
// reads or writes the database except the GM's teasers (useTeasers, one small document).
import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Star } from "lucide-react";
import type { EffectDef } from "../../../shared/effects.ts";
import {
  COST_BUCKETS,
  costBucket,
  DOES_FAMILIES,
  facetCounts,
  libraryFacets,
  RESOURCES,
  STATUS_ROLES,
  statusKeys,
  WHEN_FAMILIES,
  cleanTeasers,
  type Facets,
  type FacetFilter,
  type StatusRole,
  type Teaser,
} from "../../../shared/facets.ts";
import { nameHue } from "../../../shared/statusIcons.ts";
import { useDoc } from "../../api.ts";
import { effectText } from "./EffectBuilder.tsx";
import { LibraryStatusIcon } from "./StatusIcons.tsx";

/** Facets for every entry of a library, worked out again only when the library changes. */
export function useFacets(library: Record<string, EffectDef>): Record<string, Facets> {
  return useMemo(() => libraryFacets(library), [library]);
}

/** Each entry's rules as a sentence, for searching: "burn" finds Passives that only use Burn in their rules. */
export function useDescribed(library: Record<string, EffectDef>): (id: string) => string {
  const text = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, d] of Object.entries(library)) out[id] = d.rules.length ? effectText(d, library) : "";
    return out;
  }, [library]);
  return (id: string) => text[id] ?? "";
}

// ---- Pins: kept in this browser per game, never in the database ----

const pinListeners = new Set<() => void>();
const pinKey = (gameId: string) => `solp-pins-${gameId}`;
const readPins = (gameId: string): string => {
  try {
    return localStorage.getItem(pinKey(gameId)) ?? "[]";
  } catch {
    return "[]";
  }
};

/** Entries this person starred in this game: they sort first in every list. */
export function usePins(gameId: string): { pins: Set<string>; toggle: (id: string) => void } {
  const raw = useSyncExternalStore(
    (l) => {
      pinListeners.add(l);
      return () => void pinListeners.delete(l);
    },
    () => readPins(gameId),
    () => "[]",
  );
  const pins = useMemo(() => {
    try {
      const list = JSON.parse(raw);
      return new Set<string>(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
  const toggle = (id: string) => {
    const next = new Set(pins);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    try {
      localStorage.setItem(pinKey(gameId), JSON.stringify([...next].slice(-200)));
    } catch {
      // Private windows can refuse storage: the star just doesn't stick.
    }
    pinListeners.forEach((l) => l());
  };
  return { pins, toggle };
}

export function PinButton({ on, onToggle, name }: { on: boolean; onToggle: () => void; name: string }) {
  return (
    <button type="button" className={"icon pin-button" + (on ? " on" : "")} aria-pressed={on} aria-label={on ? `Unpin ${name}` : `Pin ${name}`} title={on ? "Pinned: shows first" : "Pin: show it first"} onClick={onToggle}>
      <Star aria-hidden="true" />
    </button>
  );
}

/**
 * The GM's teasers: entries hidden from players, as kind and statuses only (shared/facets.ts). One
 * document, read only while a status filter or the status lens is open, and only by players (the GM
 * has the hidden entries themselves).
 */
export function useTeasers(gameId: string | null | undefined, on: boolean): Teaser[] {
  const d = useDoc<{ list?: unknown }>(gameId && on ? `games/${gameId}/teasers/effects` : null);
  return useMemo(() => cleanTeasers(d.data?.list), [d.data]);
}

// ---- Status chips and the lens they open ----

/** Opens the status lens (StatusLens.tsx) for a status, where one is on the screen. */
export const StatusLensContext = createContext<((statusId: string) => void) | null>(null);
export const useOpenLens = () => useContext(StatusLensContext);

const roleLabel = (r: StatusRole) => STATUS_ROLES.find((x) => x.value === r)!.label;

/** A status as a coloured chip, with the role an entry plays with it. Tapping it opens the status lens. */
export function StatusChip({
  id,
  library,
  roles,
  guessed,
  active,
  onClick,
  plain,
}: {
  id: string;
  library: Record<string, EffectDef>;
  roles?: StatusRole[];
  guessed?: boolean;
  active?: boolean;
  onClick?: () => void;
  /** Just the chip, not a button (inside a label or another button). */
  plain?: boolean;
}) {
  const open = useOpenLens();
  const def = library[id];
  if (!def) return null;
  const hue = nameHue(def.name);
  const go = plain ? undefined : (onClick ?? (open ? () => open(id) : undefined));
  const body = (
    <>
      <LibraryStatusIcon id={id} def={def} size={16} />
      {roles?.length ? <em>{roles.map(roleLabel).join(", ")}</em> : null}
      <span>{def.name}</span>
      {guessed && <span className="muted" title="Read from its words">?</span>}
    </>
  );
  const cls = "status-chip" + (active ? " active" : "") + (guessed ? " guessed" : "");
  const style = { "--hue": hue } as React.CSSProperties;
  return go ? (
    <button type="button" className={cls} style={style} onClick={go} title={guessed ? `${def.name}, read from its words` : `Everything about ${def.name}`}>
      {body}
    </button>
  ) : (
    <span className={cls} style={style}>
      {body}
    </span>
  );
}

/** An entry's statuses as chips, those a filter asks for first and lit. */
export function StatusChips({ f, library, highlight = [], plain }: { f: Facets; library: Record<string, EffectDef>; highlight?: string[]; plain?: boolean }) {
  const ids = Object.keys(f.statuses).sort((a, b) => Number(highlight.includes(b)) - Number(highlight.includes(a)));
  if (!ids.length) return null;
  return (
    <>
      {ids.map((id) => (
        <StatusChip key={id} id={id} library={library} roles={f.statuses[id].roles} guessed={f.statuses[id].guessed} active={highlight.includes(id)} plain={plain} />
      ))}
    </>
  );
}

/** The When families an entry fires on, as small tags. */
export function WhenTags({ f }: { f: Facets }) {
  return (
    <>
      {f.when.map((w) => (
        <span key={w} className="when-tag">
          {WHEN_FAMILIES.find((x) => x.value === w)!.label}
        </span>
      ))}
    </>
  );
}

// ---- The filter groups ----

export type FacetGroup = "statuses" | "when" | "does" | "resources" | "tags" | "costs";

export const GROUP_TITLES: Record<FacetGroup, string> = {
  statuses: "Status effect",
  when: "When it fires",
  does: "What it does",
  resources: "Resource",
  tags: "Build tags",
  costs: "Passive Cost",
};

export type Entry = [string, EffectDef, Facets];

interface GroupProps {
  group: FacetGroup;
  entries: Entry[];
  filter: FacetFilter;
  setFilter: (f: FacetFilter) => void;
  library: Record<string, EffectDef>;
  described?: (id: string) => string;
  pinned?: (id: string) => boolean;
}

const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** The options of one group with how many entries each would show. Options that would show none are left out unless picked. */
export function groupOptions({ group, entries, filter, library, described, pinned }: Omit<GroupProps, "setFilter">): { value: string; label: string; n: number }[] {
  const keys = (d: EffectDef, f: Facets): string[] =>
    group === "statuses" ? statusKeys(f, filter.role) : group === "costs" ? (d.kind === "passive" ? [costBucket(d.cost)] : []) : group === "tags" ? f.tags.map((t) => t.toLowerCase()) : (f[group] as string[]);
  const counts = facetCounts(entries, filter, group, keys, { described, pinned });
  const picked = filter[group] as string[];
  let options: { value: string; label: string }[];
  if (group === "statuses") options = Object.keys(counts).concat(picked.filter((p) => !(p in counts))).map((id) => ({ value: id, label: library[id]?.name ?? "Unknown" }));
  else if (group === "tags") {
    const names = new Map<string, string>();
    for (const [, , f] of entries) for (const t of f.tags) if (!names.has(t.toLowerCase())) names.set(t.toLowerCase(), t);
    options = [...names].map(([value, label]) => ({ value, label }));
  } else if (group === "when") options = WHEN_FAMILIES.map((w) => ({ value: w.value, label: w.label }));
  else if (group === "does") options = DOES_FAMILIES.map((d) => ({ value: d.value, label: d.label }));
  else if (group === "resources") options = RESOURCES.map((r) => ({ value: r.value, label: r.label }));
  else options = COST_BUCKETS.map((c) => ({ value: c.value, label: c.label }));
  const out = options.map((o) => ({ ...o, n: counts[o.value] ?? 0 })).filter((o) => o.n > 0 || picked.includes(o.value));
  return group === "statuses" || group === "tags" ? out.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)) : out;
}

/** One group as a list of checkable options with counts (the picker's sidebar, the phone's filter sheet, a menu). */
export function FacetSection(props: GroupProps & { limit?: number; chips?: boolean }) {
  const { group, filter, setFilter, library, limit = 8, chips } = props;
  const [all, setAll] = useState(false);
  const options = groupOptions(props);
  const picked = filter[group] as string[];
  const shown = all ? options : options.slice(0, Math.max(limit, picked.length));
  const set = (value: string) => setFilter({ ...filter, [group]: toggleIn(picked, value) });
  return (
    <fieldset className={"facet-section" + (chips ? " chips" : "")}>
      <legend>{GROUP_TITLES[group]}</legend>
      {group === "statuses" && (
        <div className="seg" role="group" aria-label="Role">
          {[{ value: undefined, label: "Any role" }, ...STATUS_ROLES].map((r) => (
            <button key={r.label} type="button" className={filter.role === r.value ? "on" : ""} aria-pressed={filter.role === r.value} title={"hint" in r ? r.hint : undefined} onClick={() => setFilter({ ...filter, role: r.value })}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {options.length === 0 && <span className="muted small">{group === "tags" ? "No build tags yet" : "None here"}</span>}
      <div className="facet-options">
        {shown.map((o) => {
          const on = picked.includes(o.value);
          return (
            <label key={o.value} className={"facet-option" + (on ? " on" : "") + (o.n === 0 ? " none" : "")}>
              <input type="checkbox" checked={on} onChange={() => set(o.value)} />
              {group === "statuses" ? <StatusChip id={o.value} library={library} plain /> : <span>{o.label}</span>}
              <span className="facet-n">{o.n}</span>
            </label>
          );
        })}
      </div>
      {options.length > shown.length && (
        <button type="button" className="link small" onClick={() => setAll(true)}>
          + {options.length - shown.length} more
        </button>
      )}
    </fieldset>
  );
}

/** The filters that are on, as tokens with an ×, so they read as a sentence above the list. */
export function ActiveFilters({ filter, setFilter, library, budgetLabel }: { filter: FacetFilter; setFilter: (f: FacetFilter) => void; library: Record<string, EffectDef>; budgetLabel?: string }) {
  const tokens: { key: string; kind: string; label: ReactNode; drop: () => void }[] = [];
  for (const id of filter.statuses)
    tokens.push({ key: `s${id}`, kind: filter.role ? roleLabel(filter.role) : "Status", label: library[id]?.name ?? "Unknown", drop: () => setFilter({ ...filter, statuses: filter.statuses.filter((x) => x !== id) }) });
  const simple = (group: "when" | "does" | "resources" | "costs", list: { value: string; label: string }[], kind: string) => {
    for (const v of filter[group]) tokens.push({ key: group + v, kind, label: list.find((x) => x.value === v)?.label ?? v, drop: () => setFilter({ ...filter, [group]: filter[group].filter((x: string) => x !== v) }) });
  };
  simple("when", WHEN_FAMILIES, "When");
  simple("does", DOES_FAMILIES, "Does");
  simple("resources", RESOURCES, "Resource");
  simple("costs", COST_BUCKETS as unknown as { value: string; label: string }[], "Cost");
  for (const t of filter.tags) tokens.push({ key: `t${t}`, kind: "Tag", label: t, drop: () => setFilter({ ...filter, tags: filter.tags.filter((x) => x !== t) }) });
  if (filter.maxCost !== undefined) tokens.push({ key: "budget", kind: "Cost", label: budgetLabel ?? `up to ${filter.maxCost}`, drop: () => setFilter({ ...filter, maxCost: undefined }) });
  if (filter.automatedOnly) tokens.push({ key: "auto", kind: "", label: "Automated only", drop: () => setFilter({ ...filter, automatedOnly: false }) });
  if (filter.pinnedOnly) tokens.push({ key: "pin", kind: "", label: "Pinned only", drop: () => setFilter({ ...filter, pinnedOnly: false }) });
  if (!tokens.length) return null;
  return (
    <span className="filter-tokens">
      {tokens.map((t) => (
        <span key={t.key} className="filter-token">
          {t.kind && <small>{t.kind}</small>} {t.label}
          <button type="button" className="icon" aria-label={`Remove filter ${typeof t.label === "string" ? t.label : t.kind}`} onClick={t.drop}>
            ×
          </button>
        </span>
      ))}
    </span>
  );
}
