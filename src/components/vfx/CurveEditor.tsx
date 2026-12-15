// The VFX editor's Advanced mode for one layer: keyframe curves over time (shared/vfx.ts LayerCurves).
// A small graph per property: drag a key to change when and how much, tap empty space to add one, and
// pick how it eases to the next. Arrow keys nudge the picked key.
import { ClipboardPaste, Copy, Plus, Save, Trash2 } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { RangeInput } from "../RangeInput.tsx";
import { copyCurves, deletePreset, savePreset, useCurveClip, useSavedPresets } from "./curveClipboard.ts";
import {
  addKey,
  CURVE_EASES,
  CURVE_PRESETS,
  pasteCurves,
  CURVE_PROPS,
  curveProp,
  MAX_CURVE_KEYS,
  MAX_CURVE_SECONDS,
  moveKey,
  newCurve,
  sampleCurve,
  type CurveEase,
  type CurveKey,
  type CurveProp,
  type LayerCurves,
} from "../../../shared/vfx.ts";

const W = 320;
const H = 130;
const PAD = 12;
/** What a curve's graph shows at first; it grows to fit keys set further out. */
const VIEW: Record<CurveProp, [number, number]> = {
  opacity: [0, 1],
  scale: [0, 2],
  rotate: [-180, 180],
  x: [-100, 100],
  y: [-100, 100],
  brightness: [0, 2],
};

const round = (n: number, step: number) => Math.round(Math.round(n / step) * step * 1000) / 1000;
const showValue = (prop: CurveProp, v: number) => (prop === "opacity" ? `${Math.round(v * 100)}%` : `${round(v, curveProp(prop).step)}${curveProp(prop).unit}`);

function Graph({ prop, keys, picked, onPick, onChange }: { prop: CurveProp; keys: CurveKey[]; picked: number; onPick: (i: number) => void; onChange: (keys: CurveKey[], pick?: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const meta = curveProp(prop);
  const lo = Math.max(meta.min, Math.min(VIEW[prop][0], ...keys.map((k) => k.v - (k.spread ?? 0))));
  const hi = Math.min(meta.max, Math.max(VIEW[prop][1], ...keys.map((k) => k.v + (k.spread ?? 0))));
  const x = (t: number) => PAD + t * (W - 2 * PAD);
  const y = (v: number) => H - PAD - ((v - lo) / (hi - lo || 1)) * (H - 2 * PAD);
  const at = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    return { t: Math.min(1, Math.max(0, (px - PAD) / (W - 2 * PAD))), v: lo + ((H - PAD - py) / (H - 2 * PAD)) * (hi - lo) };
  };
  const path = Array.from({ length: 81 }, (_, i) => {
    const t = i / 80;
    return `${i ? "L" : "M"}${x(t).toFixed(1)},${y(sampleCurve(keys, t)).toFixed(1)}`;
  }).join(" ");
  const restY = y(meta.rest);
  // The variance: a band around the curve that each particle (or each play) may stray within.
  const spreadKeys = keys.map((k) => ({ ...k, v: k.spread ?? 0 }));
  const band = keys.some((k) => k.spread)
    ? Array.from({ length: 81 }, (_, i) => {
        const t = i / 80;
        return [x(t), sampleCurve(keys, t), sampleCurve(spreadKeys, t)] as const;
      })
    : null;
  const bandPath = band
    ? band.map(([px, v, sp], i) => `${i ? "L" : "M"}${px.toFixed(1)},${y(Math.min(meta.max, v + sp)).toFixed(1)}`).join(" ") +
      " " +
      [...band].reverse().map(([px, v, sp]) => `L${px.toFixed(1)},${y(Math.max(meta.min, v - sp)).toFixed(1)}`).join(" ") +
      " Z"
    : "";
  const nudge = (e: KeyboardEvent, i: number) => {
    const k = keys[i];
    const dt = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : 0;
    const dv = e.key === "ArrowUp" ? meta.step * (e.shiftKey ? 10 : 1) : e.key === "ArrowDown" ? -meta.step * (e.shiftKey ? 10 : 1) : 0;
    if (!dt && !dv) return;
    e.preventDefault();
    onChange(moveKey(keys, i, k.t + dt, k.v + dv, prop), i);
  };
  return (
    <svg
      ref={svg}
      className="vfx-curve-graph"
      viewBox={`0 0 ${W} ${H}`}
      role="group"
      aria-label={`${meta.label} over time`}
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget && !(e.target as Element).classList.contains("vfx-curve-bg")) return;
        const p = at(e);
        const next = addKey(keys, { t: Math.round(p.t * 100) / 100, v: Math.min(meta.max, Math.max(meta.min, round(p.v, meta.step))) });
        if (next !== keys) {
          const i = next.findIndex((k) => k.t === Math.round(p.t * 100) / 100);
          onChange(next, i);
          drag.current = i;
          svg.current!.setPointerCapture(e.pointerId);
        }
      }}
      onPointerMove={(e) => {
        if (drag.current === null) return;
        const p = at(e);
        onChange(moveKey(keys, drag.current, p.t, p.v, prop), drag.current);
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <rect className="vfx-curve-bg" x={0} y={0} width={W} height={H} rx={6} />
      {[0.25, 0.5, 0.75].map((t) => (
        <line key={t} className="vfx-curve-grid" x1={x(t)} x2={x(t)} y1={PAD} y2={H - PAD} />
      ))}
      <line className="vfx-curve-rest" x1={PAD} x2={W - PAD} y1={restY} y2={restY} />
      {band && <path className="vfx-curve-band" d={bandPath} />}
      <path className="vfx-curve-line" d={path} />
      {keys.map((k, i) => (
        <circle
          key={i}
          className={"vfx-curve-key" + (i === picked ? " picked" : "")}
          cx={x(k.t)}
          cy={y(k.v)}
          r={i === picked ? 7 : 5.5}
          tabIndex={0}
          role="button"
          aria-label={`Key ${i + 1}: ${Math.round(k.t * 100)}% through, ${showValue(prop, k.v)}`}
          aria-pressed={i === picked}
          onKeyDown={(e) => nudge(e, i)}
          onFocus={() => onPick(i)}
          onPointerDown={(e) => {
            e.stopPropagation();
            onPick(i);
            drag.current = i;
            svg.current!.setPointerCapture(e.pointerId);
          }}
        />
      ))}
    </svg>
  );
}

/**
 * Keyframe curves for one layer: which property, its graph, the picked key's numbers, and how long
 * one pass lasts. `once`: the VFX plays one time, so "Auto" length means "as long as it plays".
 * `perParticle` (particle layers): each particle follows the curves over its own life, so there's no
 * length to set. Every point can have a variance: particles each stray within it by their own amount;
 * other layers pick a new amount each time they play (each pass, when they loop).
 */
export function CurveEditor({ curves, once, perParticle = false, onChange }: { curves?: LayerCurves; once: boolean; perParticle?: boolean; onChange: (c: LayerCurves | undefined) => void }) {
  const [prop, setProp] = useState<CurveProp>(() => CURVE_PROPS.find((p) => curves?.[p.value]?.length)?.value ?? "opacity");
  const [picked, setPicked] = useState(0);
  const keys = curves?.[prop];
  const meta = curveProp(prop);
  const set = (patch: Partial<LayerCurves>) => {
    const next: LayerCurves = { ...curves, ...patch };
    for (const p of CURVE_PROPS) if (!next[p.value]?.length) delete next[p.value];
    onChange(CURVE_PROPS.some((p) => next[p.value]?.length) ? next : undefined);
  };
  const setKeys = (k: CurveKey[] | undefined, pick?: number) => {
    set({ [prop]: k });
    if (pick !== undefined) setPicked(pick);
  };
  const key = keys?.[Math.min(picked, keys.length - 1)];
  const ki = keys ? Math.min(picked, keys.length - 1) : 0;
  const len = curves?.seconds ?? 0;
  return (
    <div className="vfx-curves">
      <CurveTools curves={curves} prop={prop} perParticle={perParticle} onChange={onChange} />
      <div className="segmented vfx-curve-props" role="tablist" aria-label="Curve">
        {CURVE_PROPS.map((p) => {
          const on = !!curves?.[p.value]?.length;
          return (
            <button
              key={p.value}
              type="button"
              role="tab"
              aria-selected={prop === p.value}
              className={"chip" + (prop === p.value ? " active" : "") + (on ? " has-curve" : "")}
              onClick={() => {
                setProp(p.value);
                setPicked(0);
              }}
            >
              {p.label}
              {on && <span className="vfx-curve-dot" aria-label="(has a curve)" />}
            </button>
          );
        })}
      </div>
      {keys ? (
        <>
          <Graph prop={prop} keys={keys} picked={ki} onPick={setPicked} onChange={setKeys} />
          <p className="muted small vfx-curve-hint">
            {perParticle ? "Each particle follows this curve from when it appears (left) to when it fades (right). " : ""}
            Drag a point to change it, or tap an empty spot to add one (up to {MAX_CURVE_KEYS}). The dashed line is the layer's normal look; the shaded band is its variance.
          </p>
          {key && (
            <div className="row wrap vfx-controls vfx-curve-key-fields">
              <label className="field">
                <span>When</span>
                <input
                  type="number"
                  aria-label="When (percent through)"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(key.t * 100)}
                  onChange={(e) => e.target.value !== "" && setKeys(moveKey(keys, ki, Number(e.target.value) / 100, key.v, prop), ki)}
                />
              </label>
              <label className="field">
                <span>{meta.label}</span>
                <input
                  type="number"
                  aria-label={`${meta.label} at this point`}
                  min={prop === "opacity" ? 0 : meta.min}
                  max={prop === "opacity" ? 100 : meta.max}
                  step={prop === "opacity" ? 1 : meta.step}
                  value={prop === "opacity" ? Math.round(key.v * 100) : key.v}
                  onChange={(e) => e.target.value !== "" && setKeys(moveKey(keys, ki, key.t, prop === "opacity" ? Number(e.target.value) / 100 : Number(e.target.value), prop), ki)}
                />
              </label>
              <label
                className="field"
                title={
                  perParticle
                    ? "Each particle picks its own amount within this, either way, so no two look the same"
                    : once
                      ? "Each time it plays, the layer picks its own amount within this, either way (a slash can land at a new angle every time)"
                      : "Each pass of the curve picks its own amount within this, either way, so the loop never repeats exactly"
                }
              >
                <span>Variance ±</span>
                <input
                  type="number"
                  aria-label={perParticle ? "Variance between particles at this point" : "Variance each play at this point"}
                  min={0}
                  max={prop === "opacity" ? 100 : meta.max - meta.min}
                  step={prop === "opacity" ? 1 : meta.step}
                  value={prop === "opacity" ? Math.round((key.spread ?? 0) * 100) : (key.spread ?? 0)}
                  onChange={(e) => {
                    if (e.target.value === "") return;
                    const raw = prop === "opacity" ? Number(e.target.value) / 100 : Number(e.target.value);
                    const spread = Math.min(meta.max - meta.min, Math.max(0, Math.round(raw * 1000) / 1000));
                    setKeys(keys.map((k, i) => (i === ki ? withSpread(k, spread) : k)), ki);
                  }}
                />
              </label>
              <label className="field">
                <span>To the next point</span>
                <select
                  value={key.ease ?? "inOut"}
                  disabled={ki === keys.length - 1}
                  onChange={(e) => setKeys(keys.map((k, i) => (i === ki ? withEase(k, e.target.value as CurveEase) : k)))}
                >
                  {CURVE_EASES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="icon"
                aria-label="Remove this point"
                title="Remove this point"
                disabled={keys.length <= 1}
                onClick={() => {
                  setKeys(keys.filter((_, i) => i !== ki), Math.max(0, ki - 1));
                }}
              >
                <Trash2 aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="row wrap vfx-curve-actions">
            <button type="button" className="link" onClick={() => setKeys(undefined)}>
              Remove {meta.label.toLowerCase()} curve
            </button>
          </div>
        </>
      ) : (
        <div className="row wrap vfx-curve-empty">
          <span className="muted small">No {meta.label.toLowerCase()} curve: the layer keeps its normal {meta.label.toLowerCase()}.</span>
          <button type="button" onClick={() => setKeys(newCurve(prop), 0)}>
            <Plus aria-hidden="true" /> Add {meta.label.toLowerCase()} curve
          </button>
        </div>
      )}
      {curves && !perParticle && (
        <label className="field vfx-curve-length">
          <span>
            One pass takes <b>{len > 0 ? `${len}s` : once ? "Auto (as long as it plays)" : "Auto (2s, repeating)"}</b>
          </span>
          <span className="row vfx-slider-row">
            <RangeInput
              aria-label="Curve length in seconds"
              min={0}
              max={MAX_CURVE_SECONDS}
              step={0.1}
              value={len}
              onChange={(e) => {
                const s = Number(e.target.value);
                set({ seconds: s > 0 ? s : undefined });
              }}
            />
          </span>
        </label>
      )}
    </div>
  );
}

function withSpread(k: CurveKey, spread: number): CurveKey {
  const { spread: _, ...rest } = k;
  return spread > 0 ? { ...rest, spread } : rest;
}

function withEase(k: CurveKey, ease: CurveEase): CurveKey {
  const { ease: _, ...rest } = k;
  return ease === "inOut" ? rest : { ...rest, ease };
}

/**
 * Copy and paste curves between layers (and VFX), and start a curve from a preset: built-in ones, or
 * ones the GM saved. Kept on this device only.
 */
function CurveTools({ curves, prop, perParticle, onChange }: { curves?: LayerCurves; prop: CurveProp; perParticle: boolean; onChange: (c: LayerCurves | undefined) => void }) {
  const clip = useCurveClip();
  const saved = useSavedPresets();
  const [naming, setNaming] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const keys = curves?.[prop];
  const meta = curveProp(prop);
  const mine = saved.filter((p) => p.prop === prop);
  const builtIn = CURVE_PRESETS.filter((p) => p.prop === prop);
  const say = (text: string) => {
    setNote(text);
    setTimeout(() => setNote((n) => (n === text ? "" : n)), 2000);
  };
  const apply = (value: string) => {
    const [from, i] = value.split(":");
    const p = (from === "mine" ? mine : builtIn)[Number(i)];
    if (p) onChange(pasteCurves(curves, prop, { kind: "one", prop, keys: p.keys }, perParticle));
  };
  const clipLabel = clip ? (clip.kind === "all" ? "Paste all curves" : `Paste ${curveProp(clip.prop).label.toLowerCase()} curve`) : "Paste";
  return (
    <div className="row wrap vfx-curve-tools">
      <button type="button" className="chip" disabled={!keys} title={`Copy this ${meta.label.toLowerCase()} curve`} onClick={() => keys && (copyCurves({ kind: "one", prop, keys }), say("Copied"))}>
        <Copy aria-hidden="true" /> Copy curve
      </button>
      <button type="button" className="chip" disabled={!curves} title="Copy every curve on this layer" onClick={() => curves && (copyCurves({ kind: "all", curves }), say("Copied all"))}>
        <Copy aria-hidden="true" /> Copy all
      </button>
      <button
        type="button"
        className="chip"
        disabled={!clip}
        title={clip?.kind === "one" ? `Puts the copied curve on ${meta.label.toLowerCase()}` : "Replaces this layer's curves with the copied ones"}
        onClick={() => clip && (onChange(pasteCurves(curves, prop, clip, perParticle)), say("Pasted"))}
      >
        <ClipboardPaste aria-hidden="true" /> {clipLabel}
      </button>
      <select className="vfx-curve-preset" aria-label={`${meta.label} presets`} value="" onChange={(e) => e.target.value && apply(e.target.value)}>
        <option value="">Presets…</option>
        <optgroup label="Ready-made">
          {builtIn.map((p, i) => (
            <option key={p.name} value={`built:${i}`}>
              {p.name}
            </option>
          ))}
        </optgroup>
        {mine.length > 0 && (
          <optgroup label="Saved on this device">
            {mine.map((p, i) => (
              <option key={p.name} value={`mine:${i}`}>
                {p.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {naming === null ? (
        <button type="button" className="chip" disabled={!keys} title="Save this curve to use again on this device" onClick={() => setNaming("")}>
          <Save aria-hidden="true" /> Save as preset
        </button>
      ) : (
        <form
          className="row vfx-curve-save"
          onSubmit={(e) => {
            e.preventDefault();
            if (keys && naming.trim()) {
              savePreset({ name: naming.trim(), prop, keys });
              say("Preset saved");
            }
            setNaming(null);
          }}
        >
          <input autoFocus aria-label="Preset name" placeholder="Preset name" maxLength={40} value={naming} onChange={(e) => setNaming(e.target.value)} />
          <button type="submit" className="chip" disabled={!naming.trim()}>
            Save
          </button>
          <button type="button" className="chip" onClick={() => setNaming(null)}>
            Cancel
          </button>
        </form>
      )}
      {mine.length > 0 && (
        <details className="vfx-curve-mine">
          <summary className="small muted">Saved ({mine.length})</summary>
          <ul className="plain">
            {mine.map((p) => (
              <li key={p.name} className="row">
                <span className="small">{p.name}</span>
                <button type="button" className="icon" aria-label={`Delete preset ${p.name}`} title="Delete preset" onClick={() => deletePreset(p)}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <span className="muted small" role="status">
        {note}
      </span>
    </div>
  );
}
