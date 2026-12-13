// Under an entry's editor: what its rules say it's about (filled in, never typed), the build tags
// its maker gives it, and statuses picked by hand (shared/facets.ts). Tags and picked statuses are
// saved on the entry, so they travel with it to the Workshop.
import { useState } from "react";
import { X } from "lucide-react";
import type { EffectDef } from "../../../shared/effects.ts";
import { DOES_FAMILIES, effectFacets, MAX_BUILD_TAGS, MAX_STATUS_TAGS, RESOURCES, STATUS_ROLES, type StatusRole } from "../../../shared/facets.ts";
import { StatusChips, WhenTags } from "./Facets.tsx";

/** What the rules show about an entry, as chips. */
export function FoundFacets({ id, def, library }: { id: string; def: EffectDef; library: Record<string, EffectDef> }) {
  const f = effectFacets(def, library, id);
  const empty = !Object.keys(f.statuses).length && !f.does.length && !f.resources.length && def.kind === "status";
  if (empty) return null;
  return (
    <div className="found-facets">
      <StatusChips f={f} library={library} />
      {def.kind !== "status" && <WhenTags f={f} />}
      {f.does
        .filter((x) => x !== "statuses")
        .map((x) => (
          <span key={x} className="chip static">
            {DOES_FAMILIES.find((y) => y.value === x)!.label}
          </span>
        ))}
      {f.resources.map((r) => (
        <span key={r} className="chip static muted">
          {RESOURCES.find((y) => y.value === r)!.label}
        </span>
      ))}
    </div>
  );
}

export function FacetEditor({
  id,
  def,
  library,
  onChange,
  disabled,
}: {
  id: string;
  def: EffectDef;
  library: Record<string, EffectDef>;
  onChange: (d: EffectDef) => void;
  disabled?: boolean;
}) {
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState<StatusRole>("paysOff");
  const tags = def.tags ?? [];
  const picked = def.statusTags ?? [];
  // Tags already used in this game, so a set keeps to the same words.
  const known = [...new Set(Object.values(library).flatMap((d) => d.tags ?? []))].filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase())).sort();
  const statuses = Object.entries(library)
    .filter(([sid, d]) => d.kind === "status" && sid !== id)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const setTags = (next: string[]) => onChange(next.length ? { ...def, tags: next } : (({ tags: _t, ...rest }) => rest)(def));
  const setPicked = (next: { effectId: string; role: StatusRole }[]) => onChange(next.length ? { ...def, statusTags: next } : (({ statusTags: _s, ...rest }) => rest)(def));
  const addTag = () => {
    const t = tag.replace(/\s+/g, " ").trim().slice(0, 30);
    if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase()) && tags.length < MAX_BUILD_TAGS) setTags([...tags, t]);
    setTag("");
  };
  return (
    <section className="bench-sec facet-editor" aria-label="Tags">
      <h4 className="bench-head">
        Found in its rules <span className="muted small">Filled in for you: lists filter by these. Tap a status to see everything about it.</span>
      </h4>
      <FoundFacets id={id} def={def} library={library} />
      {def.kind !== "status" && (
        <>
          <h4 className="bench-head">
            Build tags <span className="muted small">Your own words for the builds it suits, like Pyromancer. They show on Workshop listings, so people can tell what a big set holds.</span>
          </h4>
          <div className="row wrap">
            {tags.map((t) => (
              <span key={t} className="filter-token">
                #{t}
                <button type="button" className="icon" aria-label={`Remove tag ${t}`} disabled={disabled} onClick={() => setTags(tags.filter((x) => x !== t))}>
                  ×
                </button>
              </span>
            ))}
            {tags.length < MAX_BUILD_TAGS && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  addTag();
                }}
              >
                <input aria-label="New build tag" list={`tags-${id}`} placeholder="Add a tag" value={tag} maxLength={30} disabled={disabled} onChange={(e) => setTag(e.target.value)} />
                <datalist id={`tags-${id}`}>
                  {known.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <button type="submit" disabled={disabled || !tag.trim()}>
                  Add
                </button>
              </form>
            )}
          </div>
        </>
      )}
      <h4 className="bench-head">
        Statuses by hand{" "}
        <span className="muted small">
          {def.rules.length ? "Add a status its rules don't name." : "For one with no rules: say which statuses it's about. Picking any replaces the guesses read from its words."}
        </span>
      </h4>
      {picked.map((p, i) => (
        <div key={p.effectId + p.role} className="row picked-status">
          <span>{STATUS_ROLES.find((r) => r.value === p.role)!.label}</span>
          <strong>{library[p.effectId]?.name ?? "Deleted status"}</strong>
          <button type="button" className="icon" aria-label={`Remove ${library[p.effectId]?.name ?? "status"}`} disabled={disabled} onClick={() => setPicked(picked.filter((_, j) => j !== i))}>
            <X aria-hidden="true" />
          </button>
        </div>
      ))}
      {picked.length < MAX_STATUS_TAGS && statuses.length > 0 && (
        <div className="row wrap">
          <select aria-label="Role" value={role} disabled={disabled} onChange={(e) => setRole(e.target.value as StatusRole)}>
            {STATUS_ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <select aria-label="Status" value={status} disabled={disabled} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Pick a status…</option>
            {statuses.map(([sid, d]) => (
              <option key={sid} value={sid}>
                {d.name || "Unnamed"}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={disabled || !status || picked.some((p) => p.effectId === status && p.role === role)}
            onClick={() => {
              setPicked([...picked, { effectId: status, role }]);
              setStatus("");
            }}
          >
            Add
          </button>
        </div>
      )}
    </section>
  );
}
