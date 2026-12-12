// New VFX: pick what it's for, then start from a ready-made look, a copy of one of yours, a share
// code, or blank.
import { X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { blankVfx, cleanVfx, copyVfx, newLayer, VFX_TEMPLATES, type VfxDef, type VfxKind } from "../../../../shared/vfx.ts";
import { decodeVfx, KIND_INFO, KIND_ORDER, kindOf, STUDIO_TEMPLATES } from "../../../../shared/vfxStudio.ts";
import { useDialogFocus } from "../../useDialogFocus.ts";
import { Thumb } from "./Shelf.tsx";

type Source = "ready" | "mine" | "code";

/** A blank VFX for a kind: one layer that suits it. */
export function blankOfKind(kind: VfxKind): VfxDef {
  const b = blankVfx();
  const layer = kind === "attack" ? "strike" : kind === "map" ? "area" : kind === "move" ? "afterimage" : kind === "outcome" ? "text" : "aura";
  return cleanVfx({ ...b, kind, play: kind === "status" ? "loop" : "proc", target: kind === "attack" || kind === "ego" ? "them" : undefined, layers: [newLayer(layer)] });
}

export function NewVfxDialog({ library, onCreate, onClose }: { library: Record<string, VfxDef>; onCreate: (d: VfxDef) => void; onClose: () => void }) {
  const [kind, setKind] = useState<VfxKind>("attack");
  const [source, setSource] = useState<Source>("ready");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box);
  const ready = useMemo(
    () => [
      ...STUDIO_TEMPLATES.filter((t) => t.kind === kind).map((t) => ({ key: t.key, name: t.name, hint: t.hint, def: t.make() })),
      ...VFX_TEMPLATES.map((t) => ({ key: t.key, name: t.name, hint: "Status look", def: t.make() })).filter((t) => kindOf(t.def) === kind),
    ],
    [kind],
  );
  const mine = useMemo(
    () =>
      Object.entries(library)
        .map(([id, d]) => ({ key: id, name: d.name || "Unnamed", hint: KIND_INFO[kindOf(cleanVfx(d))].label, def: cleanVfx(d) }))
        .sort((a, b) => Number(kindOf(b.def) === kind) - Number(kindOf(a.def) === kind) || a.name.localeCompare(b.name)),
    [library, kind],
  );
  const counts = useMemo(() => {
    const c: Partial<Record<VfxKind, number>> = {};
    for (const d of Object.values(library)) c[kindOf(cleanVfx(d))] = (c[kindOf(cleanVfx(d))] ?? 0) + 1;
    return c;
  }, [library]);
  const tiles = source === "ready" ? ready : mine;
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label="New VFX" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div ref={box} className="overlay-box wide studio-new">
        <div className="overlay-head">
          <h2>New VFX</h2>
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="studio-new-grid">
          <div className="studio-new-kinds" role="radiogroup" aria-label="What it's for">
            {KIND_ORDER.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={"studio-kind" + (kind === k ? " active" : "")} onClick={() => setKind(k)}>
                <b>
                  {KIND_INFO[k].label}
                  {counts[k] ? <span className="muted small"> · {counts[k]}</span> : null}
                </b>
                <span className="muted small">{KIND_INFO[k].hint}</span>
              </button>
            ))}
          </div>
          <div className="studio-new-right">
            <div className="row wrap studio-new-sources" role="radiogroup" aria-label="Start from">
              {(
                [
                  ["ready", "Ready-made"],
                  ["mine", "Copy one of yours"],
                  ["code", "Paste a share code"],
                ] as [Source, string][]
              ).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={source === v} className={"chip" + (source === v ? " active" : "")} onClick={() => setSource(v)}>
                  {label}
                </button>
              ))}
              <Link className="chip" to="/workshop">
                From the Workshop
              </Link>
            </div>
            {source === "code" ? (
              <div className="studio-code">
                <textarea rows={5} aria-label="Share code" placeholder="SOLPVFX1-…" value={code} onChange={(e) => setCode(e.target.value)} />
                {error && <p className="error small">{error}</p>}
                <button
                  type="button"
                  className="primary"
                  disabled={!code.trim()}
                  onClick={() => {
                    try {
                      onCreate(decodeVfx(code));
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  Add it
                </button>
              </div>
            ) : (
              <div className="studio-templates">
                <button type="button" className="studio-template" onClick={() => onCreate(blankOfKind(kind))}>
                  <span className="studio-template-pv blank">+</span>
                  <span className="studio-template-cap">
                    Blank
                    <span className="muted small">One layer to start</span>
                  </span>
                </button>
                {tiles.map((t) => (
                  <button key={t.key} type="button" className="studio-template" onClick={() => onCreate(source === "mine" ? copyVfx(t.def) : { ...t.def, kind: t.def.kind ?? kind })}>
                    <Thumb def={t.def} big />
                    <span className="studio-template-cap">
                      {t.name}
                      <span className="muted small">{t.hint}</span>
                    </span>
                  </button>
                ))}
                {tiles.length === 0 && <p className="muted small">{source === "mine" ? "No VFX in this game yet." : "No ready-made looks for this one yet: start blank."}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
