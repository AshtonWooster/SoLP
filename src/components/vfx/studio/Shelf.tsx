// The Studio's shelf: search, a chip per kind with counts, and the game's VFX grouped by kind, each
// with a small live thumbnail and where it plays.
import { Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { cleanVfx, isBoardLayer, playLabel, type VfxDef, type VfxKind } from "../../../../shared/vfx.ts";
import { KIND_INFO, KIND_ORDER, kindOf } from "../../../../shared/vfxStudio.ts";
import { VfxView } from "../VfxView.tsx";

/** A small still-ish picture of a VFX: its token layers on a sample, and a hint of its map layers. */
export function Thumb({ def, big = false }: { def: VfxDef; big?: boolean }) {
  const token = def.layers.filter((l) => !isBoardLayer(l) && l.type !== "motion" && l.type !== "sound" && l.type !== "weather");
  const board = def.layers.filter(isBoardLayer);
  const first = board[0] ?? def.layers.find((l) => l.type === "weather");
  return (
    <span className={"studio-thumb" + (big ? " big" : "")} aria-hidden="true">
      {first && <span className={`studio-thumb-art art-${first.strike ?? first.path ?? first.area ?? first.mark ?? first.weather ?? first.type}`} style={{ "--c": first.color, "--c2": first.color2 ?? first.color } as React.CSSProperties} />}
      <span className="token player vfx-sample">{token.length > 0 && <VfxView def={{ ...def, layers: token }} stacks={6} />}</span>
    </span>
  );
}

export interface ShelfProps {
  library: Record<string, VfxDef>;
  selected: string | null;
  onSelect: (id: string) => void;
  /** "Plays on Burn, Bleed" for a VFX. */
  whereLabel: (def: VfxDef) => string;
  head: ReactNode;
}

export function Shelf({ library, selected, onSelect, whereLabel, head }: ShelfProps) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<VfxKind | "all">("all");
  const all = useMemo(() => Object.entries(library).map(([id, d]) => [id, cleanVfx(d)] as const), [library]);
  const counts = useMemo(() => {
    const c: Partial<Record<VfxKind, number>> = {};
    for (const [, d] of all) c[kindOf(d)] = (c[kindOf(d)] ?? 0) + 1;
    return c;
  }, [all]);
  const q = search.trim().toLowerCase();
  const shown = all.filter(([, d]) => (kind === "all" || kindOf(d) === kind) && (!q || d.name.toLowerCase().includes(q))).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const groups = KIND_ORDER.map((k) => [k, shown.filter(([, d]) => kindOf(d) === k)] as const).filter(([, list]) => list.length);
  return (
    <aside className="studio-shelf" aria-label="Your VFX">
      {head}
      <label className="studio-search">
        <Search aria-hidden="true" />
        <input aria-label="Search" placeholder="Search VFX" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <div className="studio-chips" role="radiogroup" aria-label="Kind">
        <button type="button" role="radio" aria-checked={kind === "all"} className={"chip" + (kind === "all" ? " active" : "")} onClick={() => setKind("all")}>
          All <span className="muted">{all.length}</span>
        </button>
        {KIND_ORDER.filter((k) => counts[k]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={"chip" + (kind === k ? " active" : "")} onClick={() => setKind(k)}>
            {KIND_INFO[k].plural} <span className="muted">{counts[k]}</span>
          </button>
        ))}
      </div>
      <div className="studio-list">
        {groups.map(([k, list]) => (
          <div key={k} className="studio-list-group">
            <h4 className="studio-group">
              {KIND_INFO[k].plural}
              <span>{list.length}</span>
            </h4>
            <ul className="plain">
              {list.map(([id, d]) => (
                <li key={id}>
                  <button type="button" className={"studio-row" + (id === selected ? " selected" : "")} aria-current={id === selected ? "true" : undefined} onClick={() => onSelect(id)}>
                    <Thumb def={d} />
                    <span className="studio-row-text">
                      <strong>{d.name || "Unnamed"}</strong>
                      <span className="muted small">
                        {d.perHit ? "Attack set" : playLabel(d.play)} · {whereLabel(d)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {shown.length === 0 && <p className="muted small">{q || kind !== "all" ? "No VFX match." : "No VFX yet. Make one with New."}</p>}
      </div>
    </aside>
  );
}
