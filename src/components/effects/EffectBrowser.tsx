// Picking a Passive (or a GM character's Proficiency) from the game's library: a large popup with
// filters read from each entry's rules (shared/facets.ts), instead of a long menu of names. It only
// filters: it never suggests a build. Entries the GM hid can show, nameless, under a status filter
// ("Hidden by GM"), from the GM's teasers.
import { useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { isLive, PASSIVE_SLOTS, passiveFits, type EffectDef, type PassiveSlot } from "../../../shared/effects.ts";
import { DOES_FAMILIES, emptyFacetFilter, filterCount, matchesFacets, overBudget, teaserRoles, type FacetFilter, type Teaser } from "../../../shared/facets.ts";
import { Overlay } from "../player/Overlay.tsx";
import { effectText } from "./EffectBuilder.tsx";
import { ActiveFilters, FacetSection, PinButton, useOpenLens, StatusChip, StatusChips, useDescribed, useFacets, usePins, useTeasers, WhenTags, type Entry, type FacetGroup } from "./Facets.tsx";
import { NewEffectPopup, Pips, useLibrary } from "./library.tsx";
import { StatusLensProvider } from "./StatusLens.tsx";

type Sort = "name" | "cost";

export interface BrowserProps {
  kind: "passive" | "proficiency";
  title: string;
  /** Passives: only those made for this gear (and older ones made for nothing in particular). */
  slot?: PassiveSlot;
  exclude?: string[];
  /** Passives: the Passive Cost left on this gear; dearer ones show dimmed, with why. */
  costLeft?: number;
  onPick: (id: string, library: Record<string, EffectDef>) => void;
  onClose: () => void;
}

/** A hidden entry under a status filter: its kind and statuses, no name and no words. */
function TeaserCard({ t, library, statuses }: { t: Teaser; library: Record<string, EffectDef>; statuses: string[] }) {
  return (
    <li className="browse-card teaser" aria-label="Hidden by your GM">
      <div className="browse-head">
        <span className="browse-name muted">Hidden by GM</span>
        <span className="muted small">{t.slot ? `${PASSIVE_SLOTS.find((s) => s.value === t.slot)!.label} Passive` : t.k === "proficiency" ? "Proficiency" : t.k === "die" ? "Dice effect" : "Passive"}</span>
      </div>
      <div className="browse-meta">
        {statuses.filter((id) => t.s[id]).map((id) => (
          <StatusChip key={id} id={id} library={library} roles={teaserRoles(t, id)} plain />
        ))}
      </div>
    </li>
  );
}

export function EffectBrowser({ kind, title, slot, exclude = [], costLeft, onPick, onClose }: BrowserProps) {
  const lib = useLibrary()!;
  const library = lib.library;
  const facets = useFacets(library);
  const described = useDescribed(library);
  const { pins, toggle } = usePins(lib.gameId);
  const [filter, setFilter] = useState<FacetFilter>(emptyFacetFilter);
  const [compact, setCompact] = useState(false);
  const [sort, setSort] = useState<Sort>("name");
  const [making, setMaking] = useState(false);
  // Phones: the filters open as their own sheet over the list.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const teasers = useTeasers(lib.gameId, !lib.isGm && filter.statuses.length > 0);
  // A character sheet has its own lens (with what the character has); elsewhere the picker brings one.
  const outerLens = useOpenLens();

  const pool: Entry[] = useMemo(
    () =>
      Object.entries(library)
        .filter(([id, d]) => d.kind === kind && !exclude.includes(id) && !d.pending && (!slot || passiveFits(d, slot)))
        .map(([id, d]) => [id, d, facets[id]] as Entry),
    [library, facets, kind, slot, exclude],
  );
  const opts = (id: string) => ({ described: described(id), pinned: pins.has(id) });
  const list = pool
    .filter(([id, d, f]) => matchesFacets(d, f, filter, opts(id)) && (filter.maxCost === undefined || !overBudget(d, filter.maxCost)))
    .sort(
      (a, b) =>
        Number(pins.has(b[0])) - Number(pins.has(a[0])) ||
        Number(overBudget(a[1], costLeft)) - Number(overBudget(b[1], costLeft)) ||
        (sort === "cost" ? (a[1].cost ?? 0) - (b[1].cost ?? 0) : 0) ||
        a[1].name.localeCompare(b[1].name),
    );
  const teased = filter.statuses.length
    ? teasers.filter((t) => t.k === kind && (!slot || !t.slot || t.slot === slot) && filter.statuses.some((id) => teaserRoles(t, id).some((r) => !filter.role || r === filter.role)))
    : [];
  const groups: FacetGroup[] = ["statuses", "when", "does", "resources", "tags", ...(kind === "passive" ? (["costs"] as FacetGroup[]) : [])];
  const noun = kind === "passive" ? `${slot ? `${PASSIVE_SLOTS.find((s) => s.value === slot)!.label} ` : ""}Passives` : "Proficiencies";
  const active = filterCount(filter);
  const budgetLabel = costLeft !== undefined ? `fits my ${costLeft} left` : undefined;

  const filters = (
    <div className="browse-filters">
      {groups.map((g) => (
        <FacetSection key={g} group={g} entries={pool} filter={filter} setFilter={setFilter} library={library} described={described} pinned={(id) => pins.has(id)} />
      ))}
      <fieldset className="facet-section">
        <legend>More</legend>
        {costLeft !== undefined && (
          <label className="facet-option">
            <input type="checkbox" checked={filter.maxCost !== undefined} onChange={(e) => setFilter({ ...filter, maxCost: e.target.checked ? costLeft : undefined })} />
            <span>Fits my {costLeft} Cost left</span>
          </label>
        )}
        <label className="facet-option">
          <input type="checkbox" checked={!!filter.automatedOnly} onChange={(e) => setFilter({ ...filter, automatedOnly: e.target.checked })} />
          <span>Automated only</span>
        </label>
        <label className="facet-option">
          <input type="checkbox" checked={!!filter.pinnedOnly} onChange={(e) => setFilter({ ...filter, pinnedOnly: e.target.checked })} />
          <span>Pinned only</span>
        </label>
      </fieldset>
    </div>
  );

  const popup = (
      <Overlay title={title} onClose={onClose} className="effect-browser">
        <div className={"browse" + (filtersOpen ? " filters-open" : "")}>
          <div className="browse-bar">
            <label className="browse-search">
              <span className="sr-only">Search {noun}</span>
              <ActiveFilters filter={filter} setFilter={setFilter} library={library} budgetLabel={budgetLabel} />
              <input type="search" placeholder="Search names and what they do…" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} autoFocus />
            </label>
            <button type="button" className={"browse-filters-button chip" + (active ? " active" : "")} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              <SlidersHorizontal aria-hidden="true" /> Filters{active ? ` · ${active}` : ""}
            </button>
            <span className="muted small browse-count" role="status">
              {list.length} of {pool.length} {noun}
            </span>
            {(active > 0 || filter.text) && (
              <button type="button" className="link small" onClick={() => setFilter(emptyFacetFilter())}>
                Clear
              </button>
            )}
            <span className="seg browse-view" role="group" aria-label="View">
              <button type="button" className={compact ? "" : "on"} aria-pressed={!compact} onClick={() => setCompact(false)}>
                Cards
              </button>
              <button type="button" className={compact ? "on" : ""} aria-pressed={compact} onClick={() => setCompact(true)}>
                Compact
              </button>
            </span>
            {kind === "passive" && (
              <label className="small browse-sort">
                Sort{" "}
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="name">Name</option>
                  <option value="cost">Cost</option>
                </select>
              </label>
            )}
          </div>
          <div className="browse-body">
            <aside className="browse-side" aria-label="Filters">
              {filters}
              <button type="button" className="chip go browse-show" onClick={() => setFiltersOpen(false)}>
                Show {list.length} {noun}
              </button>
            </aside>
            <ul className={"plain browse-list" + (compact ? " compact" : "")}>
              {list.map(([id, d, f]) => {
                const over = overBudget(d, costLeft);
                const text = d.rules.length ? effectText(d, library) : d.note || "";
                return (
                  <li key={id} className={"browse-card" + (over ? " over" : "")}>
                    <div className="browse-head">
                      <span className="browse-name">{d.name || "Unnamed"}</span>
                      {kind === "passive" && <Pips used={Math.abs(d.cost ?? 0)} max={Math.abs(d.cost ?? 0)} negative={(d.cost ?? 0) < 0} label={`Passive Cost ${d.cost ?? 0}`} />}
                      {kind === "passive" && <span className="muted small">Cost {d.cost ?? 0}</span>}
                      <WhenTags f={f} />
                      <span className="browse-actions">
                        {over && <span className="warn-text small">Needs {d.cost}: {costLeft} left</span>}
                        <PinButton on={pins.has(id)} name={d.name} onToggle={() => toggle(id)} />
                        <button type="button" className={over ? "" : "chip go"} onClick={() => (onPick(id, library), onClose())}>
                          {kind === "passive" ? "Slot" : "Add"}
                        </button>
                      </span>
                    </div>
                    {!compact && text && <p className="browse-text">{text}</p>}
                    <div className="browse-meta">
                      <StatusChips f={f} library={library} highlight={filter.statuses} />
                      {!compact &&
                        f.does
                          .filter((x) => x !== "statuses")
                          .slice(0, 3)
                          .map((x) => (
                            <span key={x} className="chip static">
                              {DOES_FAMILIES.find((y) => y.value === x)!.label}
                            </span>
                          ))}
                      {f.tags.map((t) => (
                        <span key={t} className="build-tag">
                          #{t}
                        </span>
                      ))}
                      {d.rules.length > 0 && !isLive(d) && <span className="chip static warn">Waiting for approval</span>}
                      {!f.automated && !compact && <span className="muted small">Words only: your GM runs it</span>}
                    </div>
                  </li>
                );
              })}
              {teased.map((t, i) => (
                <TeaserCard key={`teaser${i}`} t={t} library={library} statuses={filter.statuses} />
              ))}
              {list.length === 0 && teased.length === 0 && <li className="muted browse-empty">{pool.length ? "Nothing matches these filters." : `No ${noun} in the library yet.`}</li>}
            </ul>
          </div>
          <div className="browse-foot">
            {costLeft !== undefined && list.some(([, d]) => overBudget(d, costLeft)) && filter.maxCost === undefined && <span className="muted small">Dimmed ones cost more than the {costLeft} left here.</span>}
            {lib.gameId && (
              <button type="button" onClick={() => setMaking(true)}>
                + New {kind === "passive" ? "Passive" : "Proficiency"}
              </button>
            )}
          </div>
        </div>
        {making && <NewEffectPopup kind={kind} slot={slot} onCreated={(id, l) => (onPick(id, l), onClose())} onClose={() => setMaking(false)} />}
      </Overlay>
  );
  return outerLens ? popup : <StatusLensProvider>{popup}</StatusLensProvider>;
}

/** The button that opens the picker, where a menu of names used to be. */
export function BrowseButton({ label, disabled, ...props }: Omit<BrowserProps, "onClose" | "title"> & { label: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="piece add browse-open" disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <EffectBrowser {...props} title={label.replace(/^\+\s*/, "").replace(/…$/, "")} onClose={() => setOpen(false)} />}
    </>
  );
}
