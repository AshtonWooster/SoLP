// The Studio's timeline: a track per layer with a bar from when it starts to when it ends (drag the
// bar to move it, its right edge to change how long it lasts), solo and mute, markers for the screen
// effects, and the playhead.
import { ClipboardPaste, Plus } from "lucide-react";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { LAYER_TYPES, MAX_LAYER_SECONDS, MAX_LAYERS, MAX_MOTION_SECONDS, type VfxDef, type VfxLayer, type VfxLayerType } from "../../../../shared/vfx.ts";

export const layerLabel = (t: VfxLayerType) => LAYER_TYPES.find((x) => x.value === t)?.label ?? t;

/** What a layer's track says after its type: its look. */
export function layerDetail(l: VfxLayer): string {
  return l.text ?? l.strike ?? l.path ?? l.aura ?? l.shape ?? l.tint ?? l.motion ?? l.area ?? l.mark ?? l.weather ?? (l.type === "sound" ? (l.sound ? "linked" : "no link yet") : "");
}

/** How long a layer's bar is, in seconds: its length, or a Motion layer's duration. Undefined: the whole pass. */
export const barLength = (l: VfxLayer): number | undefined => (l.type === "motion" ? l.duration : l.length);

const swatch = (l: VfxLayer) => (l.type === "motion" || l.type === "sound" ? "var(--muted)" : l.color);

export interface TimelineProps {
  def: VfxDef;
  /** Length of one pass, ms. */
  total: number;
  time: number;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (d: VfxDef) => void;
  onSeek: (ms: number) => void;
  solo: Set<string>;
  muted: Set<string>;
  onSolo: (id: string) => void;
  onMute: (id: string) => void;
  onAdd: (t: VfxLayerType) => void;
  onPaste?: () => void;
  snap: boolean;
  onSnap: (on: boolean) => void;
}

export function Timeline({ def, total, time, selected, onSelect, onChange, onSeek, solo, muted, onSolo, onMute, onAdd, onPaste, snap, onSnap }: TimelineProps) {
  const lane = useRef<HTMLDivElement>(null);
  const secs = Math.max(0.5, total / 1000);
  const step = snap ? 0.1 : 0.01;
  const round = (n: number) => Math.round(n / step) * step;
  const toSec = (dx: number) => (lane.current ? (dx / lane.current.getBoundingClientRect().width) * secs : 0);
  const setLayer = (l: VfxLayer) => onChange({ ...def, layers: def.layers.map((x) => (x.id === l.id ? l : x)) });

  /** Drag a bar (move its start) or its end (change how long it lasts). */
  const drag = (e: ReactPointerEvent, l: VfxLayer, edge: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(l.id);
    const x0 = e.clientX;
    const delay0 = l.delay ?? 0;
    const len0 = barLength(l) ?? Math.max(0.1, secs - delay0);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = toSec(ev.clientX - x0);
      if (edge) {
        // A Motion layer's end is its Duration (it has no length).
        if (l.type === "motion") {
          const duration = Math.min(MAX_MOTION_SECONDS, Math.max(0.1, round(len0 + d)));
          setLayer({ ...l, duration: Math.round(duration * 100) / 100 });
          return;
        }
        const length = Math.min(MAX_LAYER_SECONDS, Math.max(0.05, round(len0 + d)));
        setLayer({ ...l, length: Math.round(length * 100) / 100 });
      } else {
        const delay = Math.min(MAX_LAYER_SECONDS, Math.max(0, round(delay0 + d)));
        setLayer({ ...l, delay: delay > 0 ? Math.round(delay * 100) / 100 : undefined });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const ticks = Array.from({ length: Math.floor(secs / 0.5) + 1 }, (_, i) => i * 0.5);
  const at = (s: number) => `${Math.min(100, (s / secs) * 100)}%`;
  const s = def.screen;
  const markers = [
    s?.hitStop ? { label: `Hit-stop ${s.hitStop} ms`, color: "#e3c14a" } : null,
    s?.shake ? { label: `Screen shake ${s.shake}×`, color: "#d9734a" } : null,
    s?.flash ? { label: "Flash", color: s.flash } : null,
    s?.dim ? { label: "Dim the map", color: "#6b6b8a" } : null,
  ].filter((m): m is { label: string; color: string } => !!m);
  const hasMotion = def.layers.some((l) => l.type === "motion");
  return (
    <section className="studio-timeline" aria-label="Timeline">
      <div className="studio-tl-bar">
        <strong>Timeline</strong>
        <span className="muted small">
          {def.layers.length} / {MAX_LAYERS} layers
        </span>
        <span className="studio-spacer" />
        {onPaste && (
          <button type="button" className="chip" onClick={onPaste} disabled={def.layers.length >= MAX_LAYERS}>
            <ClipboardPaste aria-hidden="true" /> Paste layer
          </button>
        )}
        <label className="row small">
          <input type="checkbox" checked={snap} onChange={(e) => onSnap(e.target.checked)} /> Snap
        </label>
        <label className="studio-add">
          <Plus aria-hidden="true" />
          <select
            aria-label="Add layer"
            value=""
            disabled={def.layers.length >= MAX_LAYERS}
            onChange={(e) => {
              if (e.target.value) onAdd(e.target.value as VfxLayerType);
            }}
          >
            <option value="">Add layer</option>
            {LAYER_TYPES.filter((t) => t.value !== "motion" || !hasMotion).map((t) => (
              <option key={t.value} value={t.value} title={t.hint}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="studio-tl-grid">
        <div className="studio-ruler">
          <span className="muted small">Layer</span>
          <div
            className="studio-ruler-lane"
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onSeek(((e.clientX - r.left) / r.width) * total);
            }}
          >
            {ticks.map((t) => (
              <span key={t} style={{ left: at(t) }}>
                {t}s
              </span>
            ))}
          </div>
        </div>
        {def.layers.map((l) => {
          const start = l.delay ?? 0;
          const len = barLength(l) ?? Math.max(0.1, secs - start);
          const sel = selected === l.id;
          const hidden = muted.has(l.id) || (solo.size > 0 && !solo.has(l.id));
          return (
            <div key={l.id} className={"studio-track" + (sel ? " selected" : "") + (hidden ? " hidden" : "")}>
              <button type="button" className="studio-track-name" aria-pressed={sel} onClick={() => onSelect(sel ? null : l.id)}>
                <span className="studio-sw" style={{ background: swatch(l) }} />
                <span className="studio-track-label">{layerLabel(l.type)}</span>
                <span className="muted small studio-track-detail">{layerDetail(l)}</span>
              </button>
              <span className="studio-sm">
                <button type="button" className={"studio-toggle" + (solo.has(l.id) ? " on" : "")} aria-pressed={solo.has(l.id)} aria-label={`Solo ${layerLabel(l.type)}`} title="Solo: only this layer plays" onClick={() => onSolo(l.id)}>
                  S
                </button>
                <button type="button" className={"studio-toggle" + (muted.has(l.id) ? " on" : "")} aria-pressed={muted.has(l.id)} aria-label={`Mute ${layerLabel(l.type)}`} title="Mute: hide this layer in the preview" onClick={() => onMute(l.id)}>
                  M
                </button>
              </span>
              <div className="studio-lane" ref={lane}>
                <div
                  className={"studio-bar" + (sel ? " selected" : "")}
                  style={{ left: at(start), width: `calc(${at(len)} - 2px)`, background: swatch(l) }}
                  role="slider"
                  tabIndex={0}
                  aria-label={`${layerLabel(l.type)} starts at`}
                  aria-valuemin={0}
                  aria-valuemax={MAX_LAYER_SECONDS}
                  aria-valuenow={start}
                  aria-valuetext={`${start}s, for ${barLength(l) ? `${barLength(l)}s` : "the whole time"}`}
                  onPointerDown={(e) => drag(e, l, false)}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    e.preventDefault();
                    e.stopPropagation();
                    const delay = Math.max(0, Math.round(((l.delay ?? 0) + (e.key === "ArrowRight" ? 0.1 : -0.1)) * 100) / 100);
                    setLayer({ ...l, delay: delay > 0 ? delay : undefined });
                  }}
                >
                  <span className="studio-bar-label">{layerDetail(l) || layerLabel(l.type)}</span>
                  <span className="studio-bar-end" aria-hidden="true" onPointerDown={(e) => drag(e, l, true)} />
                </div>
              </div>
            </div>
          );
        })}
        {markers.length > 0 && (
          <div className="studio-track screen">
            <span className="studio-track-name static">
              <span className="studio-track-label">Screen</span>
            </span>
            <span />
            <div className="studio-lane">
              {markers.map((m, i) => (
                <span key={m.label} className="studio-marker" style={{ left: `calc(${at(0)} + ${10 + i * 22}px)`, background: m.color }} title={m.label} aria-label={m.label} />
              ))}
            </div>
          </div>
        )}
        <div className="studio-playhead" style={{ "--at": `${Math.min(1, time / Math.max(1, total))}` } as React.CSSProperties} aria-hidden="true" />
      </div>
      {def.layers.length === 0 && <p className="muted small studio-empty">No layers yet: add one to see it.</p>}
    </section>
  );
}
