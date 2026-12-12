import { ArrowDown, ArrowUp, Check, Play, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { collection, deleteDoc, doc, setDoc, updateDoc } from "firebase/firestore";
import { themeIsLight } from "../theme.ts";
import { entriesOf, useEffectLibrary } from "../components/effects/library.tsx";
import type { EffectDef } from "../../shared/effects.ts";
import type { GameDoc } from "../../shared/types.ts";
import {
  AURA_STYLES,
  blankVfx,
  cleanVfx,
  copyVfx,
  DEFAULT_SIZE_VAR,
  FULL_STACKS,
  hasCurves,
  MAX_COLOR_KEYS,
  MAX_EMITTER_WIDTH,
  MAX_FLASH,
  MAX_GRAVITY,
  MAX_LAYER_SECONDS,
  MAX_SHAKE,
  MAX_SPIN,
  MAX_TRAIL,
  sampleColor,
  type ColorKey,
  type Emitter,
  type ScreenFx,
  ICON_SPOTS,
  LAYER_TYPES,
  linkStatus,
  MAX_LAYERS,
  MAX_MOTION_SECONDS,
  MAX_PARTICLES,
  MAX_SIZE,
  MAX_SPEED,
  MOTIONS,
  moveLayer,
  newLayer,
  PARTICLE_FLOWS,
  PLAY_OPTIONS,
  TARGET_OPTIONS,
  playLabel,
  PARTICLE_SHAPES,
  TINT_STYLES,
  VFX_TEMPLATES,
  TRAVEL_PATHS,
  STRIKE_STYLES,
  MAX_DIM,
  isBoardLayer,
  hasBoardLayers,
  type VfxDef,
  type VfxLayer,
  type VfxLayerType,
} from "../../shared/vfx.ts";
import { useAuth, useDoc } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { useImageUpload, IMAGE_ACCEPT } from "../components/ImageUpload.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, PageHeader, gameCrumbs } from "../components/shell/GameShell.tsx";
import { NewButton } from "../components/shell/NewButton.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { RangeInput } from "../components/RangeInput.tsx";
import { useVfxLibrary } from "../components/vfx/useVfx.ts";
import { gainMs, motionStyle, playScreenFx, VfxView } from "../components/vfx/VfxView.tsx";
import { CurveEditor } from "../components/vfx/CurveEditor.tsx";
import { BoardFx } from "../components/vfx/BoardFx.tsx";
import { TILE } from "../../shared/boardFx.ts";
import { db, friendlyError } from "../firebase.ts";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";

const SAVE_DELAY_MS = 500;
const layerLabel = (t: VfxLayerType) => LAYER_TYPES.find((x) => x.value === t)!.label;

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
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
function Slider({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; show?: (n: number) => string }) {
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
function ParticleImage({ gameId, value, onChange }: { gameId: string; value?: string; onChange: (url: string) => void }) {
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

function Color({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <label className="field vfx-color">
      <span>{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const times = (n: number) => `${n}×`;
const percent = (n: number) => `${Math.round(n * 100)}%`;
const speedLabel = (n: number) => (n <= 0 ? "Still" : times(n));
const seconds = (n: number) => (n <= 0 ? "Whole time" : `${n}s`);
const delayLabel = (n: number) => (n <= 0 ? "None" : `${n}s`);
const offLabel = (n: number) => (n <= 0 ? "Off" : times(n));
const degrees = (n: number) => `${n}°`;
const turns = (n: number) => (n === 0 ? "None" : `${n > 0 ? "" : "−"}${Math.abs(n)} turn${Math.abs(n) === 1 ? "" : "s"}`);
const gravityLabel = (n: number) => (n === 0 ? "None" : n > 0 ? `${n} down` : `${-n} up`);

/** Color over life: a strip showing the blend, and each color with when it comes in. */
function ColorLife({ layer, onChange }: { layer: VfxLayer; onChange: (colors: ColorKey[] | undefined) => void }) {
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
function EmitterControls({ layer, onChange }: { layer: VfxLayer; onChange: (e: Emitter | undefined) => void }) {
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
function Timing({ layer, onChange }: { layer: VfxLayer; onChange: (patch: Partial<VfxLayer>) => void }) {
  return (
    <div className="row wrap vfx-controls vfx-timing">
      <Slider label="Starts after" value={layer.delay ?? 0} min={0} max={MAX_LAYER_SECONDS} step={0.05} show={delayLabel} onChange={(delay) => onChange({ delay: delay > 0 ? delay : undefined })} />
      {layer.type !== "motion" && (
        <Slider label="Shows for" value={layer.length ?? 0} min={0} max={MAX_LAYER_SECONDS} step={0.05} show={seconds} onChange={(length) => onChange({ length: length > 0 ? length : undefined })} />
      )}
    </div>
  );
}

/** The editor's Advanced mode (keyframe curves) is remembered on this device only, so it never touches the database. */
const ADVANCED_KEY = "solp.vfxAdvanced";
function useAdvanced(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(ADVANCED_KEY) === "1";
    } catch {
      return false;
    }
  });
  return [
    on,
    (next) => {
      setOn(next);
      try {
        localStorage.setItem(ADVANCED_KEY, next ? "1" : "0");
      } catch {
        // Private browsing: it just isn't remembered.
      }
    },
  ];
}

/** The settings for one layer: only the ones that matter for its type. */
function LayerCard({ gameId, layer, index, count, advanced, once, onChange, onMove, onRemove }: { gameId: string; layer: VfxLayer; index: number; count: number; advanced: boolean; once: boolean; onChange: (l: VfxLayer) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void }) {
  const set = (patch: Partial<VfxLayer>) => onChange({ ...layer, ...patch });
  const isImage = layer.type === "particles" && layer.shape === "image";
  return (
    <li className="vfx-layer-card">
      <div className="row-between">
        <strong>
          <span className="vfx-swatch" style={{ background: layer.color }} /> {layerLabel(layer.type)}
        </strong>
        <span className="row">
          <button type="button" className="icon" aria-label="Move behind" title="Move behind" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp aria-hidden="true" />
          </button>
          <button type="button" className="icon" aria-label="Move in front" title="Move in front" disabled={index === count - 1} onClick={() => onMove(1)}>
            <ArrowDown aria-hidden="true" />
          </button>
          <button type="button" className="icon" aria-label={`Remove ${layerLabel(layer.type)}`} title="Remove" onClick={onRemove}>
            <X aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="row wrap vfx-controls">
        {layer.type === "aura" && <Choice label="Style" value={layer.aura ?? "glow"} options={AURA_STYLES} onChange={(aura) => set({ aura })} />}
        {layer.type === "particles" && (
          <>
            <Choice label="Shape" value={layer.shape ?? "dot"} options={PARTICLE_SHAPES} onChange={(shape) => set({ shape, glyph: shape === "glyph" ? (layer.glyph ?? "✦") : undefined })} />
            {isImage && <ParticleImage gameId={gameId} value={layer.image} onChange={(image) => set({ image })} />}
            <Choice label="Movement" value={layer.flow ?? "rise"} options={PARTICLE_FLOWS} onChange={(flow) => set({ flow })} />
          </>
        )}
        {layer.type === "tint" && <Choice label="Style" value={layer.tint ?? "pulse"} options={TINT_STYLES} onChange={(tint) => set({ tint })} />}
        {layer.type === "motion" && <Choice label="Movement" value={layer.motion ?? "shake"} options={MOTIONS} onChange={(motion) => set({ motion })} />}
        {layer.type === "icon" && <Choice label="Where" value={layer.spot ?? "topRight"} options={ICON_SPOTS} onChange={(spot) => set({ spot })} />}
        {layer.type === "travel" && <Choice label="Path" value={layer.path ?? "bolt"} options={TRAVEL_PATHS} onChange={(path) => set({ path })} />}
        {layer.type === "strike" && <Choice label="Look" value={layer.strike ?? "slash"} options={STRIKE_STYLES} onChange={(strike) => set({ strike })} />}
        {(layer.type === "icon" || layer.shape === "glyph") && (
          <label className="field vfx-glyph">
            <span>Symbol</span>
            <input value={layer.glyph ?? ""} maxLength={16} placeholder="✦" onChange={(e) => set({ glyph: e.target.value })} />
          </label>
        )}
        {layer.type !== "motion" && !isImage && <Color label="Color" value={layer.color} onChange={(color) => set({ color })} />}
        {isBoardLayer(layer) && <Color label="Glow" value={layer.color2 ?? layer.color} onChange={(color2) => set({ color2 })} />}
        {layer.type === "travel" && (
          <label className="row small">
            <input type="checkbox" checked={!!layer.impact} onChange={(e) => set({ impact: e.target.checked || undefined })} /> Burst where it lands
          </label>
        )}
        {layer.type === "particles" && !isImage && (
          <label className="field vfx-color">
            <span>Mix in</span>
            <span className="row">
              <input type="checkbox" aria-label="Mix in a second color" checked={!!layer.color2} onChange={(e) => set({ color2: e.target.checked ? "#ffffff" : undefined })} />
              {layer.color2 && <input type="color" aria-label="Second color" value={layer.color2} onChange={(e) => set({ color2: e.target.value })} />}
            </span>
          </label>
        )}
      </div>
      <div className="row wrap vfx-controls">
        {layer.type === "particles" && <Slider label="Amount" value={layer.count ?? 8} min={1} max={MAX_PARTICLES} step={1} onChange={(count) => set({ count })} />}
        {layer.type !== "tint" && <Slider label={layer.type === "motion" ? "Strength" : "Size"} value={layer.size} min={0} max={MAX_SIZE} step={0.05} show={times} onChange={(size) => set({ size })} />}
        <Slider label="Speed" value={layer.speed} min={0} max={MAX_SPEED} step={0.05} show={speedLabel} onChange={(speed) => set({ speed })} />
        {layer.type === "motion" && (
          <Slider label="Duration" value={layer.duration ?? 0} min={0} max={MAX_MOTION_SECONDS} step={0.1} show={seconds} onChange={(duration) => set({ duration: duration > 0 ? duration : undefined })} />
        )}
        {layer.type !== "motion" && <Slider label="Strength" value={layer.opacity} min={0} max={1} step={0.01} show={percent} onChange={(opacity) => set({ opacity })} />}
        {((layer.type === "particles" && layer.shape === "spark") || (layer.type === "travel" && (layer.path ?? "bolt") === "bolt")) && (
          <Slider label="Trail" value={layer.trail ?? 0} min={0} max={MAX_TRAIL} step={0.1} show={offLabel} onChange={(trail) => set({ trail: trail > 0 ? trail : undefined })} />
        )}
        {layer.type === "strike" && ["slash", "cross", "claw"].includes(layer.strike ?? "slash") && (
          <Slider label="Angle" value={layer.angle ?? -25} min={-180} max={180} step={5} show={(n) => `${n}°`} onChange={(angle) => set({ angle })} />
        )}
      </div>
      {isBoardLayer(layer) && (
        <p className="muted small">
          {layer.type === "travel"
            ? "Plays on the map once, from the character using the Page or Dice effect to the one it's used on. Link this VFX to a Page or a Dice effect for it to fly."
            : "Plays on the map once, over the character it plays on, and can be bigger than the token. Size 1 is a tile and a half across."}
        </p>
      )}
      {advanced && (
        <div className="vfx-advanced-groups">
          <div className="vfx-timeline" role="group" aria-label={`${layerLabel(layer.type)} timing`}>
            <span className="vfx-timeline-title">Timing</span>
            <Timing layer={layer} onChange={set} />
          </div>
          {layer.type === "particles" && (
            <div className="vfx-timeline" role="group" aria-label="Particle emitter">
              <span className="vfx-timeline-title">Emitter</span>
              <EmitterControls layer={layer} onChange={(emitter) => set({ emitter })} />
            </div>
          )}
          {layer.type !== "motion" && !isImage && !isBoardLayer(layer) && (
            <div className="vfx-timeline" role="group" aria-label={`${layerLabel(layer.type)} color over ${layer.type === "particles" ? "life" : "time"}`}>
              <span className="vfx-timeline-title">Color over {layer.type === "particles" ? "each particle's life" : "time"}</span>
              <ColorLife layer={layer} onChange={(colors) => set({ colors })} />
            </div>
          )}
        </div>
      )}
      {!advanced && (layer.delay || layer.length || layer.emitter || layer.colors) && <p className="muted small">This layer has timing, emitter or color settings. Turn on Advanced to change them.</p>}
      {layer.type !== "motion" &&
        !isBoardLayer(layer) &&
        (advanced ? (
          <div className="vfx-timeline" role="group" aria-label={`${layerLabel(layer.type)} timeline curves`}>
            <span className="vfx-timeline-title">{layer.type === "particles" ? "Over each particle's life" : "Timeline curves"}</span>
            <CurveEditor curves={layer.curves} once={once} perParticle={layer.type === "particles"} onChange={(curves) => onChange({ ...layer, curves })} />
          </div>
        ) : (
          hasCurves(layer) && <p className="muted small">This layer has timeline curves. Turn on Advanced to change them.</p>
        ))}
    </li>
  );
}

/** A sample token with the VFX on it, at however many stacks the GM picks. */
function Preview({ def }: { def: VfxDef }) {
  const [stacks, setStacks] = useState(3);
  // The stage starts light or dark to match the app's theme; the GM can flip it to check the other.
  const [light, setLight] = useState(themeIsLight);
  const [replay, setReplay] = useState(0);
  const [playing, setPlaying] = useState(false);
  // "When gained" VFX play once: on opening, on Replay, and whenever they're changed.
  const sig = JSON.stringify(def.layers) + def.play + JSON.stringify(def.screen);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (def.play === "loop") return setPlaying(false);
    setPlaying(true);
    playScreenFx(stage.current, def.screen);
    const t = setTimeout(() => setPlaying(false), gainMs(def));
    return () => clearTimeout(t);
  }, [sig, replay]);
  const show = def.play === "loop" || playing;
  const once = def.play !== "loop";
  const list = show ? [{ def, stacks, once }] : [];
  const board = hasBoardLayers(def);
  return (
    <div className="vfx-preview">
      {board && <BoardPreview key={`${replay}-${sig}`} def={def} light={light} />}
      <div ref={stage} className={"vfx-stage" + (light ? " light" : "")}>
        <span className="token player vfx-sample" style={motionStyle(list)}>
          {show && <VfxView key={`${replay}-${def.play}`} def={def} stacks={stacks} once={once} />}
          <span className="token-name">Preview</span>
        </span>
      </div>
      <div className="row wrap vfx-preview-controls">
        <Slider label="Stacks" value={stacks} min={1} max={FULL_STACKS} step={1} onChange={setStacks} />
        <div className="segmented vfx-bg" role="radiogroup" aria-label="Preview background">
          {[
            { v: false, label: "Dark" },
            { v: true, label: "Light" },
          ].map(({ v, label }) => (
            <button key={label} type="button" role="radio" aria-checked={light === v} className={"chip" + (light === v ? " active" : "")} onClick={() => setLight(v)}>
              {label}
            </button>
          ))}
        </div>
        {(once || board) && (
          <button type="button" onClick={() => setReplay((r) => r + 1)}>
            <Play aria-hidden="true" /> Play again
          </button>
        )}
        {!once && def.screen && (
          <button type="button" onClick={() => playScreenFx(stage.current, def.screen)} title="Screen shake and flash play when the VFX plays once, such as on a Dice effect">
            <Play aria-hidden="true" /> Try shake and flash
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Travel and Strike layers on a little map: a user on the left, a target on the right. They play once
 * (on opening, on Play again, and when changed), like they would on the map.
 */
function BoardPreview({ def, light }: { def: VfxDef; light: boolean }) {
  const W = 6;
  const H = 3;
  const from = { x: 0.9 * TILE, y: 1.5 * TILE };
  const to = { x: 4.8 * TILE, y: 1.5 * TILE };
  const play = { key: "preview", def: { ...def, layers: def.layers.filter(isBoardLayer) }, from, to };
  const tok = (p: { x: number; y: number }, name: string, side: string) => (
    <span className={`token ${side} vfx-board-token`} style={{ left: `${(p.x / (W * TILE)) * 100}%`, top: `${(p.y / (H * TILE)) * 100}%` }}>
      <span className="token-name">{name}</span>
    </span>
  );
  return (
    <div className={"vfx-stage vfx-board-stage" + (light ? " light" : "")} aria-label="Preview on the map">
      {tok(from, "User", "player")}
      {tok(to, "Target", "enemy")}
      <BoardFx plays={[play]} width={W} height={H} />
    </div>
  );
}

/** Screen shake and flash: the whole map, each time the VFX plays once. */
function ScreenControls({ screen, loop, onChange }: { screen?: ScreenFx; loop: boolean; onChange: (s: ScreenFx | undefined) => void }) {
  const s = screen ?? {};
  const set = (patch: Partial<ScreenFx>) => {
    const next: ScreenFx = { ...s, ...patch };
    for (const k of Object.keys(next) as (keyof ScreenFx)[]) if (next[k] === undefined) delete next[k];
    if (!next.flash) delete next.flashOpacity;
    onChange(next.shake || next.flash || next.dim ? next : undefined);
  };
  return (
    <section className="vfx-section" aria-label="Screen effects">
      <h3>Screen shake and flash</h3>
      <p className="muted small">
        {loop ? "Plays each time this VFX plays once: on a Dice effect or a Page. While it's on the whole time it doesn't shake the map." : "Shakes or flashes the whole map each time this VFX plays."} People who turn off animations don't see the shake.
      </p>
      <div className="row wrap vfx-controls">
        <Slider label="Screen shake" value={s.shake ?? 0} min={0} max={MAX_SHAKE} step={0.1} show={offLabel} onChange={(shake) => set({ shake: shake > 0 ? shake : undefined })} />
        <label className="field vfx-color">
          <span>Flash</span>
          <span className="row">
            <input type="checkbox" aria-label="Flash the screen" checked={!!s.flash} onChange={(e) => set({ flash: e.target.checked ? "#ffffff" : undefined, flashOpacity: e.target.checked ? 0.4 : undefined })} />
            {s.flash && <input type="color" aria-label="Flash color" value={s.flash} onChange={(e) => set({ flash: e.target.value })} />}
          </span>
        </label>
        {s.flash && <Slider label="Flash strength" value={s.flashOpacity ?? 0.4} min={0.05} max={MAX_FLASH} step={0.05} show={percent} onChange={(flashOpacity) => set({ flashOpacity })} />}
        <Slider label="Dim the map" value={s.dim ?? 0} min={0} max={MAX_DIM} step={0.05} show={(n) => (n <= 0 ? "Off" : percent(n))} onChange={(dim) => set({ dim: dim > 0 ? dim : undefined })} />
      </div>
    </section>
  );
}

/** Which status Effects the VFX plays on: tap one to turn it on or off. */
function StatusLinks({ def, effects, onChange }: { def: VfxDef; effects: [string, EffectDef][]; onChange: (d: VfxDef) => void }) {
  return (
    <section className="vfx-section" aria-label="Plays on">
      <h3>Plays on these status effects</h3>
      <p className="muted small">Tap a status effect to play this VFX on anyone who has it. Changing the VFX changes it everywhere it plays.</p>
      <div className="row wrap">
        {effects.map(([id, e]) => {
          const on = def.statuses.includes(id);
          return (
            <button key={id} type="button" className={"chip" + (on ? " active" : "")} aria-pressed={on} onClick={() => onChange(linkStatus(def, id, !on))}>
              {on ? <><Check aria-hidden="true" /> </> : ""}
              {e.name || "Unnamed"}
            </button>
          );
        })}
        {effects.length === 0 && <span className="muted">No status effects yet. Make them in the Effect library.</span>}
      </div>
    </section>
  );
}

/**
 * Which Dice effects the VFX plays on (once, each time one goes off: on a die, or slotted on a Page as an
 * On Use effect), and whether it plays on the die's owner or on the one it goes off against.
 */
function DiceLinks({ def, effects, onChange }: { def: VfxDef; effects: [string, EffectDef][]; onChange: (d: VfxDef) => void }) {
  const linked = effects.some(([id]) => def.statuses.includes(id));
  return (
    <section className="vfx-section" aria-label="Plays on Dice effects">
      <h3>Plays on these Dice effects</h3>
      <p className="muted small">Plays once each time one of these goes off, on a die or as a Page's On Use effect, whatever "Plays" is set to above.</p>
      <div className="row wrap">
        {effects.map(([id, e]) => {
          const on = def.statuses.includes(id);
          return (
            <button key={id} type="button" className={"chip" + (on ? " active" : "")} aria-pressed={on} onClick={() => onChange(linkStatus(def, id, !on))}>
              {on ? <><Check aria-hidden="true" /> </> : ""}
              {e.name || "Unnamed"}
            </button>
          );
        })}
        {effects.length === 0 && <span className="muted">No Dice effects yet. Make them in the Effect library.</span>}
      </div>
      {linked && (
        <div className="row wrap vfx-play">
          <span className="muted small">Plays</span>
          <div className="segmented" role="radiogroup" aria-label="Plays on whom">
            {TARGET_OPTIONS.map(({ value, label }) => {
              const active = (def.target ?? "me") === value;
              return (
                <button key={value} type="button" role="radio" aria-checked={active} className={"chip" + (active ? " active" : "")} onClick={() => onChange({ ...def, target: value === "them" ? "them" : undefined })}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/** Edits one VFX, saving shortly after each change. */
function VfxEditor({ gameId, id, def, effects, diceEffects, footer }: { gameId: string; id: string; def: VfxDef; effects: [string, EffectDef][]; diceEffects: [string, EffectDef][]; footer: ReactNode }) {
  const [d, setD] = useState(def);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) setD(def);
  }, [def]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const update = (next: VfxDef) => {
    setD(next);
    dirty.current = true;
    setStatus("Saving…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await setDoc(doc(db, "games", gameId, "vfx", id), cleanVfx({ ...next, updatedAt: Date.now() }));
        dirty.current = false;
        setStatus("Saved");
      } catch (err) {
        setStatus(friendlyError(err));
      }
    }, SAVE_DELAY_MS);
  };
  const setLayer = (l: VfxLayer) => update({ ...d, layers: d.layers.map((x) => (x.id === l.id ? l : x)) });
  const hasMotion = d.layers.some((l) => l.type === "motion");
  const [advanced, setAdvanced] = useAdvanced();
  return (
    <div className="item-editor vfx-editor">
      <span className={"save-state " + (status === "Saved" ? "saved" : "")}>{status}</span>
      <label className="field">
        <span>Name</span>
        <input value={d.name} maxLength={60} onChange={(e) => update({ ...d, name: e.target.value })} />
      </label>
      <Preview def={d} />
      <div className="row wrap vfx-play">
        <span className="muted small">Plays</span>
        <div className="segmented" role="radiogroup" aria-label="Plays">
          {PLAY_OPTIONS.map(({ value, label }) => (
            <button key={value} type="button" role="radio" aria-checked={d.play === value} className={"chip" + (d.play === value ? " active" : "")} onClick={() => update({ ...d, play: value })}>
              {label}
            </button>
          ))}
        </div>
        <label className="row small">
          <input type="checkbox" checked={!!d.scaleWithStacks} onChange={(e) => update({ ...d, scaleWithStacks: e.target.checked || undefined })} />
          Stronger with more stacks
        </label>
      </div>

      <ScreenControls screen={d.screen} loop={d.play === "loop"} onChange={(screen) => update({ ...d, screen })} />

      <section className="vfx-section" aria-label="Layers">
        <div className="row-between">
          <h3>Layers</h3>
          <label className="row small vfx-advanced" title="Keyframe curves: fade, grow, spin, move and brighten each layer over time">
            Advanced
            <input type="checkbox" role="switch" className="switch" aria-label="Advanced" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} />
          </label>
        </div>
        <ol className="plain vfx-layers">
          {d.layers.map((l, i) => (
            <LayerCard
              key={l.id}
              gameId={gameId}
              layer={l}
              index={i}
              count={d.layers.length}
              advanced={advanced}
              once={d.play !== "loop"}
              onChange={setLayer}
              onMove={(dir) => update(moveLayer(d, l.id, dir))}
              onRemove={() => update({ ...d, layers: d.layers.filter((x) => x.id !== l.id) })}
            />
          ))}
        </ol>
        {d.layers.length === 0 && <p className="muted">No layers: add one below to see it.</p>}
        {d.layers.length < MAX_LAYERS ? (
          <div className="row wrap vfx-add">
            <span className="muted small">Add</span>
            {LAYER_TYPES.filter((t) => t.value !== "motion" || !hasMotion).map((t) => (
              <button key={t.value} type="button" className="chip" title={t.hint} onClick={() => update({ ...d, layers: [...d.layers, newLayer(t.value, d.layers.find((l) => l.type !== "motion")?.color)] })}>
                + {t.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted small">That's the most layers one VFX can have ({MAX_LAYERS}).</p>
        )}
      </section>

      <StatusLinks def={d} effects={effects} onChange={update} />
      <DiceLinks def={d} effects={diceEffects} onChange={update} />
      <div className="row wrap">{footer}</div>
    </div>
  );
}

/**
 * The VFX editor (GM only): build looks from layers (auras, particles, tints, icons, motion), see them
 * live on a sample token, and pick the status Effects each plays on. Saved per game and reused anywhere.
 */
export function Vfx() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const own = useVfxLibrary(isGm ? id : null);
  const effectLibrary = useEffectLibrary(isGm ? id : null, true);
  const statuses = useMemo(() => entriesOf(effectLibrary, "status"), [effectLibrary]);
  const diceEffects = useMemo(() => entriesOf(effectLibrary, "die"), [effectLibrary]);
  // ?open=<id> (from the Campaign library) opens that one straight away.
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("open"));
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");

  const list = useMemo(
    () =>
      Object.entries(own ?? {})
        .filter(([, d]) => (d.name ?? "").toLowerCase().includes(search.trim().toLowerCase()))
        .sort((a, b) => (a[1].name ?? "").localeCompare(b[1].name ?? "")),
    [own, search],
  );

  if (game.loading) return <PageLoader />;
  if (!isGm) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only the GM can make VFX.</p>
          <Link to={`/games/${id}`}>Back</Link>
        </main>
      </>
    );
  }
  const statusName = (sid: string) => effectLibrary[sid]?.name;
  const create = async (from: VfxDef) => {
    const ref = doc(collection(db, "games", id, "vfx"));
    try {
      await setDoc(ref, cleanVfx({ ...from, updatedAt: Date.now() }));
      setSelected(ref.id);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };
  const current = selected && own?.[selected] ? selected : null;
  const def = current ? cleanVfx(own![current]) : undefined;

  return (
    <>
      <GameShell gameId={id}>
      <main className="items-page vfx-page">
        <PageHeader
          crumbs={gameCrumbs(id, game.data!.name, "Prep")}
          title={PLACE_NAMES.vfx}
          description="Looks for status effects and Dice effects, built from layers: glows, particles, tints, icons and motion. Make one once, then play it on as many effects as you like."
          actions={<NewButton label="New VFX" choices={[{ label: "VFX", onPick: () => void create(blankVfx()) }]} />}
        >
          {message && (
            <p className="muted" role="status">
              {message}
            </p>
          )}
        </PageHeader>

        <div className="equip-studio items-studio effects-studio">
          <div className="equip-list">
            <div className="row wrap library-filters">
              <input aria-label="Search" placeholder="Search VFX" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <ul className="plain effect-list">
              {current && (
                <li>
                  <button type="button" className="vfx-back" onClick={() => setSelected(null)}>
                    Start from a ready-made look
                  </button>
                </li>
              )}
              {list.map(([key, raw]) => {
                const d = cleanVfx(raw);
                const names = d.statuses.map(statusName).filter(Boolean);
                return (
                  <li key={key}>
                    <button type="button" className={"effect-row vfx-row" + (key === current ? " selected" : "")} onClick={() => setSelected(key)}>
                      <span className="vfx-stage tiny">
                        <span className="token player vfx-sample">
                          <VfxView def={{ ...d, layers: d.layers.filter((l) => l.type !== "motion") }} stacks={6} />
                        </span>
                      </span>
                      <span className="vfx-row-text">
                        <strong>{d.name || "Unnamed"}</strong>
                        <span className="muted small">
                          {playLabel(d.play)} · {names.length ? `Plays on ${names.join(", ")}` : "Not on any effect yet"}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {list.length === 0 && <p className="muted">{search.trim() ? "No VFX match." : "No VFX yet. Start from a ready-made look, or with New VFX."}</p>}
          </div>
          <div className="equip-editor">
            {current && def ? (
              <VfxEditor
                key={current}
                gameId={id}
                id={current}
                def={def}
                effects={statuses}
                diceEffects={diceEffects}
                footer={
                  <>
                    <button type="button" onClick={() => create(copyVfx(def))}>
                      Duplicate
                    </button>
                    <ConfirmButton
                      className="danger"
                      confirmLabel="Delete?"
                      confirmHint="Status effects keep working, without it"
                      ms={3000}
                      onConfirm={async () => {
                        await deleteDoc(doc(db, "games", id, "vfx", current)).catch((e) => setMessage(friendlyError(e)));
                        setSelected(null);
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  </>
                }
              />
            ) : (
              <div className="item-editor">
                <p className="muted">Pick a VFX to edit it, start a new one, or start from one of these:</p>
                <div className="vfx-templates">
                  {VFX_TEMPLATES.map((t) => {
                    const sample = t.make();
                    return (
                      <button key={t.key} type="button" className="vfx-template" onClick={() => create(sample)}>
                        <span className="vfx-stage small">
                          <span className="token player vfx-sample" style={motionStyle([{ def: sample, stacks: 6 }])}>
                            <VfxView def={sample} stacks={6} />
                          </span>
                        </span>
                        <span>{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
      </GameShell>
    </>
  );
}
