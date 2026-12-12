// The VFX Studio's small controls: picks, sliders with exact numbers, colors, color over time,
// the particle emitter and layer timing. Shared by the Inspector, Variants and Settings tabs.
import { X } from "lucide-react";
import { useState } from "react";
import {
  DEFAULT_SIZE_VAR,
  MAX_COLOR_KEYS,
  MAX_EMITTER_WIDTH,
  MAX_GRAVITY,
  MAX_LAYER_SECONDS,
  MAX_SPIN,
  sampleColor,
  type ColorKey,
  type Emitter,
  type VfxLayer,
} from "../../../../shared/vfx.ts";
import { RangeInput } from "../../RangeInput.tsx";
import { useImageUpload, IMAGE_ACCEPT } from "../../ImageUpload.tsx";

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A slider, with a box beside it to type an exact number (kept in range). */
export function Slider({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; show?: (n: number) => string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = (raw: string) => {
    setTyped(null);
    const n = Number(raw);
    if (raw.trim() !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n / step) * step)));
  };
  return (
    <div className="field vfx-slider">
      <span>
        {label} <b>{show ? show(value) : value}</b>
      </span>
      <span className="row vfx-slider-row">
        <RangeInput aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <input
          type="number"
          className="vfx-num"
          aria-label={`${label} (exact)`}
          min={min}
          max={max}
          step={step}
          value={typed ?? String(Math.round(value * 100) / 100)}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)}
        />
      </span>
    </div>
  );
}

/** Upload the picture an "image" particle layer shows. */
export function ParticleImage({ gameId, value, onChange }: { gameId: string; value?: string; onChange: (url: string) => void }) {
  const { busy, error, pick, editor } = useImageUpload(`games/${gameId}/assets/vfx`, "statusIcon", (url) => onChange(url));
  return (
    <div className="field vfx-image">
      <span>Image</span>
      <label className={"vfx-image-pick" + (busy ? " busy" : "")} title={value ? "Change image" : "Upload an image"}>
        {value ? <img src={value} alt="" /> : <span className="muted small">{busy ? "Uploading…" : "Upload"}</span>}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          hidden
          aria-label="Particle image"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            pick(file);
          }}
        />
      </label>
      {error && <span className="error small">{error}</span>}
      {editor}
    </div>
  );
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <label className="field vfx-color">
      <span>{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export const times = (n: number) => `${n}×`;
export const percent = (n: number) => `${Math.round(n * 100)}%`;
export const speedLabel = (n: number) => (n <= 0 ? "Still" : times(n));
export const seconds = (n: number) => (n <= 0 ? "Whole time" : `${n}s`);
export const delayLabel = (n: number) => (n <= 0 ? "None" : `${n}s`);
export const offLabel = (n: number) => (n <= 0 ? "Off" : times(n));
export const degrees = (n: number) => `${n}°`;
export const turns = (n: number) => (n === 0 ? "None" : `${n > 0 ? "" : "−"}${Math.abs(n)} turn${Math.abs(n) === 1 ? "" : "s"}`);
export const gravityLabel = (n: number) => (n === 0 ? "None" : n > 0 ? `${n} down` : `${-n} up`);

/** Color over life: a strip showing the blend, and each color with when it comes in. */
export function ColorLife({ layer, onChange }: { layer: VfxLayer; onChange: (colors: ColorKey[] | undefined) => void }) {
  const keys = layer.colors;
  if (!keys) {
    return (
      <div className="row wrap vfx-colorlife-empty">
        <span className="muted small">{layer.type === "particles" ? "Particles keep their colors as they live." : "The layer keeps its color."}</span>
        <button type="button" className="chip" onClick={() => onChange([{ t: 0, c: layer.color }, { t: 1, c: layer.color2 ?? "#ffffff" }])}>
          + Color over {layer.type === "particles" ? "life" : "time"}
        </button>
      </div>
    );
  }
  const set = (i: number, patch: Partial<ColorKey>) => {
    const next = keys.map((k, j) => (j === i ? { ...k, ...patch } : k));
    onChange([...next].sort((a, b) => a.t - b.t));
  };
  const stops = Array.from({ length: 11 }, (_, i) => `${sampleColor(keys, i / 10)} ${i * 10}%`).join(", ");
  return (
    <div className="vfx-colorlife">
      <div className="vfx-colorlife-strip" style={{ background: `linear-gradient(to right, ${stops})` }} aria-hidden="true" />
      <ol className="plain row wrap vfx-colorlife-keys">
        {keys.map((k, i) => (
          <li key={i} className="row vfx-colorlife-key">
            <input type="color" aria-label={`Color ${i + 1}`} value={k.c} onChange={(e) => set(i, { c: e.target.value })} />
            <label className="row small">
              at
              <input
                type="number"
                aria-label={`Color ${i + 1}: percent through`}
                min={0}
                max={100}
                value={Math.round(k.t * 100)}
                onChange={(e) => e.target.value !== "" && !keys.some((x, j) => j !== i && x.t === Number(e.target.value) / 100) && set(i, { t: Math.min(1, Math.max(0, Number(e.target.value) / 100)) })}
              />
              %
            </label>
            <button type="button" className="icon" aria-label={`Remove color ${i + 1}`} title="Remove" disabled={keys.length <= 2} onClick={() => onChange(keys.filter((_, j) => j !== i))}>
              <X aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <div className="row wrap">
        <button
          type="button"
          className="chip"
          disabled={keys.length >= MAX_COLOR_KEYS}
          onClick={() => {
            // In the widest gap, in the color already there.
            let at = 0.5;
            let gap = 0;
            for (let i = 0; i < keys.length - 1; i++) if (keys[i + 1].t - keys[i].t > gap) [gap, at] = [keys[i + 1].t - keys[i].t, Math.round(((keys[i].t + keys[i + 1].t) / 2) * 100) / 100];
            onChange([...keys, { t: at, c: sampleColor(keys, at) }].sort((a, b) => a.t - b.t));
          }}
        >
          + Add a color
        </button>
        <button type="button" className="link" onClick={() => onChange(undefined)}>
          Remove color over {layer.type === "particles" ? "life" : "time"}
        </button>
      </div>
    </div>
  );
}

/** Particle emitter controls: where they start, which way they fly, gravity, spin and randomness. */
export function EmitterControls({ layer, onChange }: { layer: VfxLayer; onChange: (e: Emitter | undefined) => void }) {
  const e = layer.emitter ?? {};
  const set = (patch: Partial<Emitter>) => {
    const next: Emitter = { ...e, ...patch };
    for (const k of Object.keys(next) as (keyof Emitter)[]) if (next[k] === undefined) delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const flow = layer.flow ?? "rise";
  return (
    <div className="row wrap vfx-controls vfx-emitter">
      {(flow === "rise" || flow === "fall" || flow === "swirl" || flow === "custom") && (
        <Slider label="Start width" value={e.width ?? (flow === "custom" ? 0 : 1)} min={0} max={MAX_EMITTER_WIDTH} step={0.05} show={(n) => (n <= 0 ? "One spot" : times(n))} onChange={(width) => set({ width })} />
      )}
      {flow === "burst" && (
        <>
          <Slider label="Direction" value={e.dir ?? 0} min={0} max={359} step={1} show={(n) => (n === 0 ? "Up" : degrees(n))} onChange={(dir) => set({ dir, cone: e.cone ?? 90 })} />
          <Slider label="Cone" value={e.cone ?? 360} min={0} max={360} step={1} show={(n) => (n >= 360 ? "Every way" : degrees(n))} onChange={(cone) => set({ cone })} />
        </>
      )}
      <Slider label="Gravity" value={e.gravity ?? 0} min={-MAX_GRAVITY} max={MAX_GRAVITY} step={0.1} show={gravityLabel} onChange={(gravity) => set({ gravity: gravity || undefined })} />
      <Slider label="Spin" value={e.spin ?? 0} min={-MAX_SPIN} max={MAX_SPIN} step={0.25} show={turns} onChange={(spin) => set({ spin: spin || undefined })} />
      <Slider label="Size randomness" value={e.sizeVar ?? DEFAULT_SIZE_VAR} min={0} max={1} step={0.05} show={percent} onChange={(sizeVar) => set({ sizeVar })} />
      <Slider label="Speed randomness" value={e.lifeVar ?? 0} min={0} max={1} step={0.05} show={(n) => (e.lifeVar === undefined ? "With size" : percent(n))} onChange={(lifeVar) => set({ lifeVar })} />
      {layer.emitter && (
        <button type="button" className="link" onClick={() => onChange(undefined)}>
          Reset emitter
        </button>
      )}
    </div>
  );
}

/** When a layer shows: how long after the VFX starts, and for how long. */
export function Timing({ layer, onChange }: { layer: VfxLayer; onChange: (patch: Partial<VfxLayer>) => void }) {
  return (
    <div className="row wrap vfx-controls vfx-timing">
      <Slider label="Starts after" value={layer.delay ?? 0} min={0} max={MAX_LAYER_SECONDS} step={0.05} show={delayLabel} onChange={(delay) => onChange({ delay: delay > 0 ? delay : undefined })} />
      {layer.type !== "motion" && (
        <Slider label="Shows for" value={layer.length ?? 0} min={0} max={MAX_LAYER_SECONDS} step={0.05} show={seconds} onChange={(length) => onChange({ length: length > 0 ? length : undefined })} />
      )}
    </div>
  );
}

