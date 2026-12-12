// The Studio's inspector: everything about the layer picked on the timeline, in sections (Look,
// Colors, Size and speed, Timing, then Curves, Color over time and the emitter folded away), or the
// whole VFX's screen effects when no layer is picked. The weight meter and shortcuts sit at the bottom.
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  AREA_SHAPES,
  AURA_STYLES,
  DECAL_MARKS,
  hasCurves,
  ICON_SPOTS,
  isBoardLayer,
  MAX_AREA_TILES,
  MAX_DECAL_ROUNDS,
  MAX_DIM,
  MAX_FLASH,
  MAX_GROW,
  MAX_HIT_STOP,
  MAX_MOTION_SECONDS,
  MAX_PARTICLES,
  MAX_SHAKE,
  MAX_SIZE,
  MAX_SPEED,
  MAX_TEXT,
  MAX_TRAIL,
  MOTIONS,
  PARTICLE_FLOWS,
  PARTICLE_SHAPES,
  STRIKE_STYLES,
  TINT_STYLES,
  TRAVEL_PATHS,
  WEATHER_KINDS,
  type ScreenFx,
  type VfxDef,
  type VfxLayer,
} from "../../../../shared/vfx.ts";
import { vfxWeight } from "../../../../shared/vfxStudio.ts";
import { CurveEditor } from "../CurveEditor.tsx";
import { Color, ColorLife, EmitterControls, offLabel, ParticleImage, percent, seconds, Slider, speedLabel, Timing, times } from "./Controls.tsx";
import { layerLabel } from "./Timeline.tsx";

/** A section that can fold away. */
export function Section({ title, open: start = true, children, aside }: { title: string; open?: boolean; children: ReactNode; aside?: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <section className={"studio-sec" + (open ? "" : " closed")}>
      <button type="button" className="studio-sec-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        <span>{title}</span>
        <span className="studio-spacer" />
        {aside}
      </button>
      {open && <div className="studio-sec-body">{children}</div>}
    </section>
  );
}

/** Picture tiles for a layer's look: one per option, the picked one lit. */
function Tiles<T extends string>({ label, value, options, onChange, color }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; color: string }) {
  return (
    <div className="studio-tiles" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={"studio-tile" + (value === o.value ? " active" : "")} onClick={() => onChange(o.value)} title={o.label}>
          <span className={`studio-tile-art art-${o.value}`} style={{ "--c": color } as React.CSSProperties} aria-hidden="true" />
          <span className="studio-tile-label">{o.label.replace(/ \(.*\)$/, "")}</span>
        </button>
      ))}
    </div>
  );
}

/** The look picker for a layer's type, or nothing for types with no looks. */
function Look({ gameId, layer, set }: { gameId: string; layer: VfxLayer; set: (p: Partial<VfxLayer>) => void }) {
  const c = layer.color;
  switch (layer.type) {
    case "aura":
      return <Tiles label="Style" value={layer.aura ?? "glow"} options={AURA_STYLES} onChange={(aura) => set({ aura })} color={c} />;
    case "particles":
      return (
        <>
          <Tiles label="Shape" value={layer.shape ?? "dot"} options={PARTICLE_SHAPES} onChange={(shape) => set({ shape, glyph: shape === "glyph" ? (layer.glyph ?? "✦") : undefined })} color={c} />
          {layer.shape === "image" && <ParticleImage gameId={gameId} value={layer.image} onChange={(image) => set({ image })} />}
          <Tiles label="Movement" value={layer.flow ?? "rise"} options={PARTICLE_FLOWS} onChange={(flow) => set({ flow })} color={c} />
        </>
      );
    case "tint":
      return <Tiles label="Style" value={layer.tint ?? "pulse"} options={TINT_STYLES} onChange={(tint) => set({ tint })} color={c} />;
    case "motion":
      return <Tiles label="Movement" value={layer.motion ?? "shake"} options={MOTIONS} onChange={(motion) => set({ motion })} color="#9aa6b8" />;
    case "icon":
      return <Tiles label="Where" value={layer.spot ?? "topRight"} options={ICON_SPOTS} onChange={(spot) => set({ spot })} color={c} />;
    case "travel":
      return <Tiles label="Path" value={layer.path ?? "bolt"} options={TRAVEL_PATHS} onChange={(path) => set({ path })} color={c} />;
    case "strike":
      return <Tiles label="Look" value={layer.strike ?? "slash"} options={STRIKE_STYLES} onChange={(strike) => set({ strike })} color={c} />;
    case "area":
      return <Tiles label="Shape" value={layer.area ?? "circle"} options={AREA_SHAPES} onChange={(area) => set({ area })} color={c} />;
    case "decal":
      return <Tiles label="Mark" value={layer.mark ?? "scorch"} options={DECAL_MARKS} onChange={(mark) => set({ mark })} color={c} />;
    case "weather":
      return <Tiles label="Weather" value={layer.weather ?? "rain"} options={WEATHER_KINDS} onChange={(weather) => set({ weather })} color={c} />;
    default:
      return null;
  }
}

const HINTS: Partial<Record<VfxLayer["type"], string>> = {
  travel: "Flies on the map from the one using the Page, Weapon or item to the one it's used on.",
  strike: "Plays on the map over the character, bigger than the token. Size 1 is a tile and a half across.",
  text: "A word stamped on the map over the character.",
  area: "Fills the tiles around where it plays, Size tiles out.",
  rain: "Things falling over the tiles around where it plays: arrows, debris, petals.",
  decal: "A mark left on the map under the tokens. Each person can turn marks off for their own screens in Account settings.",
  afterimage: "Fading copies of the token, along the way it came from.",
  sound: "Plays a sound from a link (an https link to an mp3 or ogg file) at its start time. Players hear it at their effects volume.",
  weather: "Covers the whole map. Pick this VFX as a map's weather in the Map editor.",
};

/** What a map layer's curves move. */
const CURVE_HINTS: Partial<Record<VfxLayer["type"], string>> = {
  travel: "Over the whole flight: fade it, grow it, spin it or push it off its line.",
  strike: "Over the whole strike, from its start: fade, grow, spin, move or brighten it.",
  text: "Over the whole pop: make the word swell, spin, rise or flicker.",
  area: "Over the area's time on the map: pulse it, grow it out, fade it away.",
  rain: "On each drop over its own fall, like particles.",
  decal: "Over the mark as it appears.",
  afterimage: "Over the whole trail.",
  weather: "Loops over the whole map: a storm that swells and dies down, fog that drifts.",
};

export interface LayerInspectorProps {
  gameId: string;
  def: VfxDef;
  layer: VfxLayer;
  onChange: (l: VfxLayer) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onCopy: () => void;
}

export function LayerInspector({ gameId, def, layer, onChange, onMove, onDuplicate, onRemove, onCopy }: LayerInspectorProps) {
  const set = (patch: Partial<VfxLayer>) => onChange({ ...layer, ...patch });
  const i = def.layers.findIndex((l) => l.id === layer.id);
  const isImage = layer.type === "particles" && layer.shape === "image";
  const board = isBoardLayer(layer);
  const t = layer.type;
  const hasColor = t !== "motion" && t !== "sound" && !isImage;
  return (
    <div className="studio-insp-body">
      <div className="studio-insp-head">
        <h3>{layerLabel(t)}</h3>
        <span className="studio-spacer" />
        <button type="button" className="icon" aria-label="Move behind" title="Move behind" disabled={i <= 0} onClick={() => onMove(-1)}>
          <ArrowUp aria-hidden="true" />
        </button>
        <button type="button" className="icon" aria-label="Move in front" title="Move in front" disabled={i >= def.layers.length - 1} onClick={() => onMove(1)}>
          <ArrowDown aria-hidden="true" />
        </button>
        <button type="button" className="icon" aria-label="Duplicate layer" title="Duplicate (D)" onClick={onDuplicate}>
          <Copy aria-hidden="true" />
        </button>
        <button type="button" className="icon" aria-label={`Remove ${layerLabel(t)}`} title="Remove" onClick={onRemove}>
          <Trash2 aria-hidden="true" />
        </button>
      </div>
      {HINTS[t] && <p className="muted small">{HINTS[t]}</p>}
      <Section title="Look">
        <Look gameId={gameId} layer={layer} set={set} />
        {(t === "icon" || layer.shape === "glyph") && (
          <label className="field vfx-glyph">
            <span>Symbol</span>
            <input value={layer.glyph ?? ""} maxLength={16} placeholder="✦" onChange={(e) => set({ glyph: e.target.value })} />
          </label>
        )}
        {t === "text" && (
          <label className="field">
            <span>Says</span>
            <input value={layer.text ?? ""} maxLength={MAX_TEXT} placeholder="CRITICAL!" onChange={(e) => set({ text: e.target.value })} />
          </label>
        )}
        {t === "sound" && (
          <label className="field">
            <span>Sound link</span>
            <input value={layer.sound ?? ""} type="url" placeholder="https://…/hit.mp3" onChange={(e) => set({ sound: e.target.value || undefined })} />
          </label>
        )}
        {t === "travel" && (
          <label className="row small">
            <input type="checkbox" checked={!!layer.impact} onChange={(e) => set({ impact: e.target.checked || undefined })} /> Burst where it lands
          </label>
        )}
        {t === "strike" && (
          <div className="row wrap studio-dir">
            <span className="muted small">Direction</span>
            <div className="segmented" role="radiogroup" aria-label="Direction">
              {[
                { v: true, label: "Follow the attack" },
                { v: false, label: "Fixed angle" },
              ].map(({ v, label }) => (
                <button key={label} type="button" role="radio" aria-checked={!!layer.follow === v} className={"chip" + (!!layer.follow === v ? " active" : "")} onClick={() => set({ follow: v || undefined })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </Section>
      {hasColor && (
        <Section title="Colors">
          <div className="row wrap">
            <Color label="Color" value={layer.color} onChange={(color) => set({ color })} />
            {(board || t === "text") && <Color label="Glow" value={layer.color2 ?? layer.color} onChange={(color2) => set({ color2 })} />}
            {t === "particles" && (
              <label className="field vfx-color">
                <span>Mix in</span>
                <span className="row">
                  <input type="checkbox" aria-label="Mix in a second color" checked={!!layer.color2} onChange={(e) => set({ color2: e.target.checked ? "#ffffff" : undefined })} />
                  {layer.color2 && <input type="color" aria-label="Second color" value={layer.color2} onChange={(e) => set({ color2: e.target.value })} />}
                </span>
              </label>
            )}
          </div>
        </Section>
      )}
      <Section title="Size and speed">
        {(t === "particles" || t === "rain" || t === "weather" || t === "afterimage") && (
          <Slider label="Amount" value={layer.count ?? 8} min={1} max={t === "afterimage" ? 8 : MAX_PARTICLES} step={1} onChange={(count) => set({ count })} />
        )}
        {t !== "tint" && t !== "sound" && (
          <Slider
            label={t === "motion" ? "Strength" : t === "area" || t === "rain" ? "Tiles out" : "Size"}
            value={layer.size}
            min={0}
            max={t === "area" || t === "rain" ? MAX_AREA_TILES : MAX_SIZE}
            step={0.05}
            show={t === "area" || t === "rain" ? (n) => `${n}` : times}
            onChange={(size) => set({ size })}
          />
        )}
        {t !== "sound" && <Slider label="Speed" value={layer.speed} min={0} max={MAX_SPEED} step={0.05} show={speedLabel} onChange={(speed) => set({ speed })} />}
        {t === "motion" && <Slider label="Duration" value={layer.duration ?? 0} min={0} max={MAX_MOTION_SECONDS} step={0.1} show={seconds} onChange={(duration) => set({ duration: duration > 0 ? duration : undefined })} />}
        {t !== "motion" && <Slider label={t === "sound" ? "Volume" : "Strength"} value={layer.opacity} min={0} max={1} step={0.01} show={percent} onChange={(opacity) => set({ opacity })} />}
        {((t === "particles" && layer.shape === "spark") || (t === "travel" && (layer.path ?? "bolt") === "bolt")) && (
          <Slider label="Trail" value={layer.trail ?? 0} min={0} max={MAX_TRAIL} step={0.1} show={offLabel} onChange={(trail) => set({ trail: trail > 0 ? trail : undefined })} />
        )}
        {t === "strike" && !layer.follow && ["slash", "cross", "claw"].includes(layer.strike ?? "slash") && (
          <Slider label="Angle" value={layer.angle ?? -25} min={-180} max={180} step={5} show={(n) => `${n}°`} onChange={(angle) => set({ angle })} />
        )}
        {t === "decal" && (
          <Slider label="Stays for" value={layer.rounds ?? 0} min={0} max={MAX_DECAL_ROUNDS} step={1} show={(n) => (n <= 0 ? "Until combat ends" : `${n} round${n === 1 ? "" : "s"}`)} onChange={(rounds) => set({ rounds: rounds > 0 ? rounds : undefined })} />
        )}
      </Section>
      <Section title="Timing">
        <Timing layer={layer} onChange={set} />
      </Section>
      {t === "particles" && (
        <Section title="Emitter" open={!!layer.emitter}>
          <EmitterControls layer={layer} onChange={(emitter) => set({ emitter })} />
        </Section>
      )}
      {hasColor && !board && t !== "weather" && (
        <Section title={`Color over ${t === "particles" ? "life" : "time"}`} open={!!layer.colors}>
          <ColorLife layer={layer} onChange={(colors) => set({ colors })} />
        </Section>
      )}
      {t !== "motion" && t !== "sound" && (
        <Section title="Curves" open={hasCurves(layer)} aside={hasCurves(layer) ? <span className="muted small">on</span> : undefined}>
          {(board || t === "weather") && <p className="muted small">{CURVE_HINTS[t]}</p>}
          <CurveEditor curves={layer.curves} once={t === "weather" ? false : board || def.play !== "loop"} perParticle={t === "particles" || t === "rain"} onChange={(curves) => set({ curves })} />
        </Section>
      )}
      <button type="button" className="link small" onClick={onCopy}>
        Copy this layer (paste it into another VFX)
      </button>
    </div>
  );
}

/** The whole VFX's screen effects: shake, flash, dim, hit-stop and growing with damage. */
export function ScreenInspector({ def, onChange }: { def: VfxDef; onChange: (d: VfxDef) => void }) {
  const s = def.screen ?? {};
  const set = (patch: Partial<ScreenFx>) => {
    const next: ScreenFx = { ...s, ...patch };
    for (const k of Object.keys(next) as (keyof ScreenFx)[]) if (next[k] === undefined) delete next[k];
    if (!next.flash) delete next.flashOpacity;
    const { screen: _old, ...rest } = def;
    onChange(Object.keys(next).length ? { ...rest, screen: next } : rest);
  };
  return (
    <div className="studio-insp-body">
      <div className="studio-insp-head">
        <h3>Whole VFX</h3>
      </div>
      <p className="muted small">Pick a layer on the timeline to change it. These play on the whole map each time the VFX plays once. People who turn off animations don't see shake or hit-stop.</p>
      <Section title="Screen">
        <Slider label="Screen shake" value={s.shake ?? 0} min={0} max={MAX_SHAKE} step={0.1} show={offLabel} onChange={(shake) => set({ shake: shake > 0 ? shake : undefined })} />
        <Slider label="Hit-stop" value={s.hitStop ?? 0} min={0} max={MAX_HIT_STOP} step={10} show={(n) => (n <= 0 ? "Off" : `${n} ms`)} onChange={(hitStop) => set({ hitStop: hitStop > 0 ? hitStop : undefined })} />
        <label className="field vfx-color">
          <span>Flash</span>
          <span className="row">
            <input type="checkbox" aria-label="Flash the screen" checked={!!s.flash} onChange={(e) => set({ flash: e.target.checked ? "#ffffff" : undefined, flashOpacity: e.target.checked ? 0.4 : undefined })} />
            {s.flash && <input type="color" aria-label="Flash color" value={s.flash} onChange={(e) => set({ flash: e.target.value })} />}
          </span>
        </label>
        {s.flash && <Slider label="Flash strength" value={s.flashOpacity ?? 0.4} min={0.05} max={MAX_FLASH} step={0.05} show={percent} onChange={(flashOpacity) => set({ flashOpacity })} />}
        <Slider label="Dim the map" value={s.dim ?? 0} min={0} max={MAX_DIM} step={0.05} show={(n) => (n <= 0 ? "Off" : percent(n))} onChange={(dim) => set({ dim: dim > 0 ? dim : undefined })} />
      </Section>
      <Section title="Grows with Damage">
        <p className="muted small">Map layers play bigger for bigger hits, up to this size at 20 damage or more.</p>
        <Slider
          label="Up to"
          value={def.grow ?? 1}
          min={1}
          max={MAX_GROW}
          step={0.1}
          show={(n) => (n <= 1 ? "Off" : times(n))}
          onChange={(grow) => {
            const { grow: _g, ...rest } = def;
            onChange(grow > 1 ? { ...rest, grow: Math.max(1.1, grow) } : rest);
          }}
        />
      </Section>
    </div>
  );
}

/** How heavy the VFX is to draw on an older phone. */
export function WeightMeter({ def }: { def: VfxDef }) {
  const w = vfxWeight(def);
  return (
    <div className="studio-weight" aria-label={`Weight on phones: ${w.label}`}>
      <div className="row-between small">
        <span>Weight on phones</span>
        <strong className={`weight-${w.label.toLowerCase()}`}>{w.label}</strong>
      </div>
      <div className="studio-meter">
        <b style={{ width: `${Math.max(4, w.score * 100)}%` }} />
      </div>
      {w.label === "Heavy" && <span className="muted small">Fewer particles or layers keeps it smooth on older phones.</span>}
    </div>
  );
}

export function Shortcuts() {
  return (
    <p className="studio-keys">
      <kbd>Space</kbd> play <kbd>←</kbd>
      <kbd>→</kbd> step <kbd>Ctrl</kbd>
      <kbd>Z</kbd> undo <kbd>D</kbd> duplicate layer
    </p>
  );
}
