// VFX: looks the GM builds in the VFX editor and plays on the map while a status Effect is on a
// character (flames for Burn, a blue glow for Shield…). Each VFX is a small stack of layers drawn
// with CSS around the token, saved as a few numbers and colors, never as images or video.
//
// Firestore: games/{gameId}/vfx/{id}  VfxDef  members read; GM write.
// A VFX lists the status Effects it plays on by library id (built-in ones too), so changing a VFX
// changes it everywhere it plays, and an Effect with no VFX looks exactly as it did before.

import { keepCredit } from "./credit.ts";
import { newId } from "./id.ts";
import type { ClashFx, Effect, EffectProc, GameDoc } from "./types.ts";

export type VfxLayerType = "aura" | "particles" | "tint" | "icon" | "motion" | "travel" | "strike" | "text" | "area" | "rain" | "decal" | "afterimage" | "sound" | "weather";
/** Area layers: the shape they fill on the map. */
export type AreaShape = "circle" | "square";
/** Decal layers: the mark left on the map. */
export type DecalMark = "scorch" | "crater" | "splatter" | "frost" | "rune";
/** Weather layers: what falls or drifts over the whole map. */
export type WeatherKind = "rain" | "snow" | "ash" | "embers" | "fog";
/**
 * Board layers (shared/boardFx.ts) play on the map itself, not on a token, and only when the VFX plays
 * once. "travel": from the one using a Page or Dice effect to the one it's used on: a bolt, a beam, a
 * slash wave, a lobbed shot or a chain of lightning. "strike": a big slash, claw, impact, shockwave or
 * pillar of light over the character it plays on, bigger than the token.
 */
export type TravelPath = "bolt" | "beam" | "wave" | "lob" | "chain";
export type StrikeStyle = "slash" | "cross" | "claw" | "impact" | "shockwave" | "pillar";
export type AuraStyle = "glow" | "ripple" | "ring";
export type ParticleShape = "dot" | "spark" | "flame" | "bubble" | "star" | "drop" | "glyph" | "image";
/** "custom": no movement of its own; particles start at the token's center, for curves to move. */
export type ParticleFlow = "rise" | "fall" | "orbit" | "burst" | "swirl" | "custom";
export type TintStyle = "steady" | "pulse" | "flicker";
export type MotionKind = "shake" | "bob" | "sway" | "throb";
/**
 * "loop": the whole time the Effect is on. The rest play once: "gain" each time the Effect is gained
 * or gains stacks, "proc" each time it goes off (its rules fire), "end" when it wears off, "clash"
 * each time a clash (any Page resolving) starts that the character is in.
 */
export type VfxPlay = "loop" | "gain" | "proc" | "end" | "clash";
export type IconSpot = "top" | "topRight" | "bottomRight" | "center";

/** One piece of a VFX. Which fields matter depends on the type. */
export interface VfxLayer {
  id: string;
  type: VfxLayerType;
  /** "#rrggbb". */
  color: string;
  /** Particles: a second color, mixed in with the first. */
  color2?: string;
  /** 1 is normal; 0 (nothing) to MAX_SIZE. */
  size: number;
  /** 1 is normal; 0 (held still) to MAX_SPEED (fast). */
  speed: number;
  /** 0 (invisible) to 1 (solid). */
  opacity: number;
  /** Particles: how many at once (at full stacks when the VFX grows with stacks). */
  count?: number;
  aura?: AuraStyle;
  shape?: ParticleShape;
  flow?: ParticleFlow;
  tint?: TintStyle;
  motion?: MotionKind;
  /** Icons, and particles shaped "glyph": a character or emoji. */
  glyph?: string;
  /** Particles shaped "image": the uploaded picture each particle shows (a download URL). */
  image?: string;
  spot?: IconSpot;
  /**
   * Motion: seconds the token moves each time the VFX plays, then it holds still. Missing: the whole
   * time (while the Effect is on, or as long as a one-time VFX plays).
   */
  duration?: number;
  /**
   * Advanced: keyframe curves that change the whole layer over time (fade, grow, spin, move, brighten).
   * Missing: the layer looks as it always has. Never on Motion layers (they move the token itself).
   */
  curves?: LayerCurves;
  /**
   * Advanced: colors over time, in place of the layer's own (particles: over each particle's life;
   * other layers: over a pass of their curves). Missing: the layer keeps its colors.
   */
  colors?: ColorKey[];
  /** Particles, advanced: how the particles are let out (width, cone, gravity, spin, randomness). */
  emitter?: Emitter;
  /** Sparks: a streak behind each one, this many times its own length. Missing: none. */
  trail?: number;
  /** Advanced: seconds after the VFX starts before this layer shows. Missing: straight away. */
  delay?: number;
  /** Advanced: seconds the layer shows for, then it's gone. Missing: as long as the VFX plays. Not on Motion (it has duration). */
  length?: number;
  /** Travel layers: the way it goes from the user to the target. */
  path?: TravelPath;
  /** Travel layers: a burst where it lands. */
  impact?: boolean;
  /** Strike layers: the look. */
  strike?: StrikeStyle;
  /** Strike layers: the direction of the cut, in degrees (0: left to right, 90: top to bottom). Missing: a diagonal. */
  angle?: number;
  /** Strike layers: cut along the line from the attacker to the target (when there is one) instead of `angle`. */
  follow?: boolean;
  /** Text layers: the word stamped on the map ("CRITICAL!"). Up to MAX_TEXT characters. */
  text?: string;
  /** Area layers: the shape filled, `size` tiles out from the middle. */
  area?: AreaShape;
  /** Decal layers: the mark. */
  mark?: DecalMark;
  /** Decal layers: rounds it stays (fading each round). Missing: until combat ends. */
  rounds?: number;
  /** Sound layers: an https link to an audio file, played at the layer's delay; `opacity` is its volume. */
  sound?: string;
  /** Weather layers: what falls or drifts over the whole map. */
  weather?: WeatherKind;
}

/** A color at a point in time: t from 0 (start) to 1 (end). */
export interface ColorKey {
  t: number;
  c: string;
}

/** How a particle layer lets its particles out. Each field missing: the layer moves as it always has. */
export interface Emitter {
  /** Rise, fall, swirl and custom: how wide the particles start, in token widths (custom starts at the center: 0). */
  width?: number;
  /** Burst: the direction the cone points, in degrees clockwise from straight up. */
  dir?: number;
  /** Burst: how wide the cone is, in degrees (360: every way). */
  cone?: number;
  /** Pulls particles down (or up, below 0) more and more over their lives. */
  gravity?: number;
  /** Whole turns each particle spins over its life (below 0: the other way). */
  spin?: number;
  /** How much sizes differ between particles, 0 (all the same) to 1. Missing: 0.4. */
  sizeVar?: number;
  /** How much particles' lives (and so speeds) differ, 0 (all the same) to 1. Missing: tied to their size, as before. */
  lifeVar?: number;
}

export const MAX_COLOR_KEYS = 6;
export const MAX_TRAIL = 4;
export const MAX_LAYER_SECONDS = 30;
export const MAX_GRAVITY = 5;
export const MAX_SPIN = 5;
export const MAX_EMITTER_WIDTH = 2;
/** The size randomness particles had before it could be set. */
export const DEFAULT_SIZE_VAR = 0.4;

// ---- Keyframe curves (the editor's Advanced mode) ----

/** What a curve changes on its layer. Values multiply or add to the layer's own look. */
export type CurveProp = "opacity" | "scale" | "rotate" | "x" | "y" | "brightness";
/** How a curve gets from one key to the next. "hold" keeps the value, then jumps at the next key. */
export type CurveEase = "linear" | "in" | "out" | "inOut" | "hold";
export interface CurveKey {
  /** When, as a share of the curve's length: 0 (start) to 1 (end). */
  t: number;
  v: number;
  /** Easing from this key to the next. Missing: "inOut". */
  ease?: CurveEase;
  /**
   * Variance: how far the value may stray from v, either way (like the envelope on a Roblox
   * NumberSequence keypoint). Particle and Rain layers: each particle or drop picks its own amount,
   * so no two look the same. Every other layer: each time it plays (each pass, when it loops) picks
   * a new amount, so a slash can land at a different angle every time. Missing: always exactly v.
   */
  spread?: number;
}
export interface LayerCurves {
  /**
   * Seconds one pass of the curves takes. Missing: as long as a one-time VFX plays, or
   * DEFAULT_CURVE_SECONDS for one that plays the whole time (curves then loop).
   */
  seconds?: number;
  opacity?: CurveKey[];
  scale?: CurveKey[];
  rotate?: CurveKey[];
  x?: CurveKey[];
  y?: CurveKey[];
  brightness?: CurveKey[];
}

export const MAX_CURVE_KEYS = 8;
export const MAX_CURVE_SECONDS = 30;
export const DEFAULT_CURVE_SECONDS = 2;

export const CURVE_PROPS: { value: CurveProp; label: string; min: number; max: number; step: number; rest: number; unit: string }[] = [
  { value: "opacity", label: "Opacity", min: 0, max: 1, step: 0.01, rest: 1, unit: "%" },
  { value: "scale", label: "Size", min: 0, max: 4, step: 0.05, rest: 1, unit: "×" },
  { value: "rotate", label: "Rotation", min: -720, max: 720, step: 5, rest: 0, unit: "°" },
  { value: "x", label: "Move sideways", min: -200, max: 200, step: 1, rest: 0, unit: "%" },
  { value: "y", label: "Move up/down", min: -200, max: 200, step: 1, rest: 0, unit: "%" },
  { value: "brightness", label: "Brightness", min: 0, max: 4, step: 0.05, rest: 1, unit: "×" },
];
export const CURVE_EASES: { value: CurveEase; label: string }[] = [
  { value: "inOut", label: "Smooth" },
  { value: "linear", label: "Straight" },
  { value: "in", label: "Speed up" },
  { value: "out", label: "Slow down" },
  { value: "hold", label: "Hold, then jump" },
];
export const curveProp = (p: CurveProp) => CURVE_PROPS.find((x) => x.value === p)!;

/** A curve that starts and ends at the property's resting value: a starting point to drag keys from. */
export function newCurve(prop: CurveProp): CurveKey[] {
  const { rest } = curveProp(prop);
  return [
    { t: 0, v: rest },
    { t: 1, v: rest },
  ];
}

/** Puts a key in, keeping keys in time order; never more than MAX_CURVE_KEYS. */
export function addKey(keys: CurveKey[], key: CurveKey): CurveKey[] {
  if (keys.length >= MAX_CURVE_KEYS || keys.some((k) => k.t === key.t)) return keys;
  return [...keys, key].sort((a, b) => a.t - b.t);
}

/** Moves a key, keeping it between its neighbours so the order never changes. */
export function moveKey(keys: CurveKey[], i: number, t: number, v: number, prop: CurveProp): CurveKey[] {
  const { min, max, step } = curveProp(prop);
  const snap = (n: number) => Math.round(Math.round(n / step) * step * 1000) / 1000;
  const lo = i > 0 ? keys[i - 1].t + 0.01 : 0;
  const hi = i < keys.length - 1 ? keys[i + 1].t - 0.01 : 1;
  const next = [...keys];
  next[i] = { ...keys[i], t: Math.round(Math.min(hi, Math.max(lo, t)) * 100) / 100, v: Math.min(max, Math.max(min, snap(v))) };
  return next;
}

const easeFns: Record<CurveEase, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  hold: () => 0,
};

/** A curve's value at time t (0 to 1): held flat before its first key and after its last. */
export function sampleCurve(keys: CurveKey[], t: number): number {
  if (keys.length === 0) return 0;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t < b.t) {
      const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return a.v + (b.v - a.v) * easeFns[a.ease ?? "inOut"](u);
    }
  }
  return keys[keys.length - 1].v;
}

const CURVE_KEYS = CURVE_PROPS.map((p) => p.value);

// ---- Copying curves, and presets ----

/** What "Copy" holds: one curve (pasted onto whichever property is open) or all of a layer's curves. */
export type CurveClip = { kind: "one"; prop: CurveProp; keys: CurveKey[] } | { kind: "all"; curves: LayerCurves };

/** A named curve to start from: built in, or saved by the GM on their device. */
export interface CurvePreset {
  name: string;
  prop: CurveProp;
  keys: CurveKey[];
}
export const MAX_SAVED_PRESETS = 30;

const k = (t: number, v: number, ease?: CurveEase): CurveKey => (ease ? { t, v, ease } : { t, v });
/** Ready-made curves for each property. */
export const CURVE_PRESETS: CurvePreset[] = [
  { name: "Fade in", prop: "opacity", keys: [k(0, 0), k(0.25, 1)] },
  { name: "Fade out", prop: "opacity", keys: [k(0, 1), k(1, 0)] },
  { name: "Fade in and out", prop: "opacity", keys: [k(0, 0), k(0.2, 1), k(0.8, 1), k(1, 0)] },
  { name: "Blink", prop: "opacity", keys: [k(0, 1, "hold"), k(0.25, 0.2, "hold"), k(0.5, 1, "hold"), k(0.75, 0.2, "hold"), k(1, 1)] },
  { name: "Pop in", prop: "scale", keys: [k(0, 0, "out"), k(0.15, 1.3), k(0.3, 1)] },
  { name: "Grow", prop: "scale", keys: [k(0, 0.3, "linear"), k(1, 1.5)] },
  { name: "Shrink away", prop: "scale", keys: [k(0, 1, "in"), k(1, 0)] },
  { name: "Pulse", prop: "scale", keys: [k(0, 1), k(0.5, 1.3), k(1, 1)] },
  { name: "Spin once", prop: "rotate", keys: [k(0, 0, "linear"), k(1, 360)] },
  { name: "Wobble", prop: "rotate", keys: [k(0, 0), k(0.25, -20), k(0.75, 20), k(1, 0)] },
  { name: "Sway", prop: "x", keys: [k(0, 0), k(0.25, -20), k(0.75, 20), k(1, 0)] },
  { name: "Rise", prop: "y", keys: [k(0, 0, "out"), k(1, 60)] },
  { name: "Drop", prop: "y", keys: [k(0, 0, "in"), k(1, -60)] },
  { name: "Hop", prop: "y", keys: [k(0, 0, "out"), k(0.5, 30, "in"), k(1, 0)] },
  { name: "Flash", prop: "brightness", keys: [k(0, 3, "out"), k(0.3, 1)] },
  { name: "Glow up", prop: "brightness", keys: [k(0, 1), k(1, 2)] },
];

/**
 * A copied curve pasted onto a layer's curves. One curve goes onto the property that's open (its
 * values kept in that property's range); all curves replace the layer's. Particles keep no length.
 */
export function pasteCurves(curves: LayerCurves | undefined, prop: CurveProp, clip: CurveClip, perParticle = false): LayerCurves | undefined {
  const next = clip.kind === "all" ? cleanCurves(clip.curves) : cleanCurves({ ...curves, [prop]: clip.keys });
  if (next && perParticle) delete next.seconds;
  return next;
}

/** A saved preset or clipboard as read back from storage: cleaned, or undefined if it's broken. */
export function cleanPreset(raw: unknown): CurvePreset | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<CurvePreset>;
  const prop = CURVE_PROPS.find((p) => p.value === r.prop)?.value;
  if (!prop) return undefined;
  const keys = cleanCurves({ [prop]: r.keys })?.[prop];
  if (!keys) return undefined;
  return { name: String(r.name ?? "").trim().slice(0, 40) || "Preset", prop, keys };
}
export function cleanClip(raw: unknown): CurveClip | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (r.kind === "all") {
    const curves = cleanCurves(r.curves);
    return curves ? { kind: "all", curves } : undefined;
  }
  const p = cleanPreset({ ...r, name: "clip" });
  return p ? { kind: "one", prop: p.prop, keys: p.keys } : undefined;
}

export const hasCurves = (l: Pick<VfxLayer, "curves">) => !!l.curves && CURVE_KEYS.some((k) => l.curves![k]?.length);

function cleanCurve(raw: unknown, prop: CurveProp): CurveKey[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const { min, max, rest } = curveProp(prop);
  const keys: CurveKey[] = [];
  for (const k of raw.slice(0, MAX_CURVE_KEYS * 2)) {
    const r = (k && typeof k === "object" ? k : {}) as Partial<CurveKey>;
    const t = Math.round(num(r.t, 0, 1, 0) * 1000) / 1000;
    if (keys.some((x) => x.t === t)) continue;
    const key: CurveKey = { t, v: num(r.v, min, max, rest) };
    const ease = CURVE_EASES.find((e) => e.value === r.ease)?.value;
    if (ease && ease !== "inOut") key.ease = ease;
    const spread = num(r.spread, 0, max - min, 0);
    if (spread > 0) key.spread = spread;
    keys.push(key);
  }
  keys.sort((a, b) => a.t - b.t);
  return keys.length ? keys.slice(0, MAX_CURVE_KEYS) : undefined;
}

/** Curves as they may be saved: known properties only, keys in order, values in range. Undefined when there are none. */
export function cleanCurves(raw: unknown): LayerCurves | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: LayerCurves = {};
  for (const p of CURVE_KEYS) {
    const c = cleanCurve(r[p], p);
    if (c) out[p] = c;
  }
  if (!hasCurves({ curves: out })) return undefined;
  const s = num(r.seconds, 0, MAX_CURVE_SECONDS, 0);
  if (s > 0) out.seconds = Math.max(0.1, s);
  return out;
}

/** One frame for the Web Animations API: where the layer is at that moment. */
export interface CurveFrame {
  offset: number;
  opacity: number;
  transform: string;
  /** Particles: their move, kept apart from the turn and size so it stays up/down on screen. */
  translate?: string;
  filter?: string;
}

/** How many even steps a pass of the curves is sampled at, on top of every key. */
const CURVE_SAMPLES = 40;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Sideways and up/down moves: "%" of the element animated (a layer's track fills the token), or "cqmin" (shares of the token, for particles). */
export interface FrameOptions {
  move?: "%" | "cqmin";
  /** Per property, -1 to 1: how far this particle strays within each key's spread. */
  jitter?: Partial<Record<CurveProp, number>>;
  /** A filter the element already has (a particle's blur or glow), kept after the brightness. */
  baseFilter?: string;
}

/**
 * The curves as frames to animate a layer (or one particle) with: sampled evenly and at every key
 * (just before a "hold" key's jump too), so the eased shape plays the same in every browser. Curves
 * left out sit at their resting value; the filter is only set when there's a brightness curve, so a
 * particle keeps its own blur or glow otherwise.
 */
export function curveFrames(curves: LayerCurves, opts: FrameOptions = {}): CurveFrame[] {
  const times = curveTimes(curves);
  const unit = opts.move ?? "%";
  const at = (p: CurveProp, t: number) => {
    const keys = curves[p];
    if (!keys?.length) return curveProp(p).rest;
    const j = opts.jitter?.[p] ?? 0;
    const v = sampleCurve(keys, t) + (j && keys.some((k) => k.spread) ? j * sampleCurve(keys.map((k) => ({ ...k, v: k.spread ?? 0 })), t) : 0);
    const { min, max } = curveProp(p);
    return Math.min(max, Math.max(min, v));
  };
  const bright = !!curves.brightness?.length;
  const base = opts.baseFilter && opts.baseFilter !== "none" ? ` ${opts.baseFilter}` : "";
  return times.map((t) => {
      const f: CurveFrame = {
        offset: t,
        opacity: r3(at("opacity", t)),
        transform: `translate(${r3(at("x", t))}${unit}, ${r3(-at("y", t))}${unit}) rotate(${r3(at("rotate", t))}deg) scale(${r3(at("scale", t))})`,
      };
      if (bright) f.filter = `brightness(${r3(at("brightness", t))})${base}`;
      return f;
    });
}

/** The times a pass is sampled at: evenly, plus every key (and just before a "hold" key's jump). */
function curveTimes(curves: LayerCurves): number[] {
  const times = new Set<number>();
  for (let i = 0; i <= CURVE_SAMPLES; i++) times.add(r3(i / CURVE_SAMPLES));
  for (const p of CURVE_KEYS) {
    const keys = curves[p] ?? [];
    keys.forEach((k, i) => {
      times.add(k.t);
      if (k.ease === "hold" && keys[i + 1]) times.add(Math.max(0, r3(keys[i + 1].t - 0.001)));
    });
  }
  return [...times].sort((a, b) => a - b);
}

/** How far gravity 1 pulls a particle over its whole life, in shares of the token (cqmin). */
export const GRAVITY_CQMIN = 50;

/**
 * One particle's frames over its own life: its curves (with its own spread), gravity and spin. Moves
 * go in `translate`, turned back against the way burst and orbit particles are turned, so "Move
 * up/down" is straight up and down on screen for every shape and movement (flames and drops are
 * drawn tilted; bursts and orbits turn each particle). Null when there's nothing to animate.
 */
export function particleFrames(layer: VfxLayer, index: number, spot: Pick<ParticleSpot, "angle" | "spin">, baseFilter?: string): CurveFrame[] | null {
  const curves = layer.curves && hasCurves(layer) ? layer.curves : undefined;
  const gravity = layer.emitter?.gravity ?? 0;
  const spin = spot.spin ?? 0;
  if (!curves && !gravity && !spin) return null;
  const jitter = particleJitter(layer, index);
  const at = (p: CurveProp, t: number) => {
    const keys = curves?.[p];
    if (!keys?.length) return curveProp(p).rest;
    const j = jitter[p];
    const v = sampleCurve(keys, t) + (j && keys.some((k) => k.spread) ? j * sampleCurve(keys.map((k) => ({ ...k, v: k.spread ?? 0 })), t) : 0);
    const { min, max } = curveProp(p);
    return Math.min(max, Math.max(min, v));
  };
  const bright = !!curves?.brightness?.length;
  const base = baseFilter && baseFilter !== "none" ? ` ${baseFilter}` : "";
  const turned = layer.flow === "burst" || layer.flow === "orbit";
  return curveTimes(curves ?? {}).map((t) => {
    // On screen: right and down.
    const dx = at("x", t);
    const dy = -at("y", t) + gravity * GRAVITY_CQMIN * t * t;
    const a = turned ? ((spot.angle + (layer.flow === "orbit" ? 360 * t : 0)) * Math.PI) / 180 : 0;
    const lx = dx * Math.cos(a) + dy * Math.sin(a);
    const ly = -dx * Math.sin(a) + dy * Math.cos(a);
    const f: CurveFrame = {
      offset: t,
      opacity: r3(at("opacity", t)),
      translate: `${r3(lx)}cqmin ${r3(ly)}cqmin`,
      transform: `rotate(${r3(at("rotate", t) + spin * 360 * t)}deg) scale(${r3(at("scale", t))})`,
    };
    if (bright) f.filter = `brightness(${r3(at("brightness", t))})${base}`;
    return f;
  });
}

/** A color over time at t (0 to 1), blended straight between its keys. */
export function sampleColor(keys: ColorKey[], t: number): string {
  if (!keys.length) return "#ffffff";
  if (t <= keys[0].t) return keys[0].c;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t < b.t) {
      const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      const ca = parseInt(a.c.slice(1), 16);
      const cb = parseInt(b.c.slice(1), 16);
      const mix = (shift: number) => Math.round(((ca >> shift) & 255) + (((cb >> shift) & 255) - ((ca >> shift) & 255)) * u);
      return "#" + [16, 8, 0].map((sh) => mix(sh).toString(16).padStart(2, "0")).join("");
    }
  }
  return keys[keys.length - 1].c;
}

/** Frames that change a layer's color (the --vc custom property, vfx.css) over time. */
export function colorFrames(keys: ColorKey[]): { offset: number; "--vc": string }[] {
  const frames = keys.map((k) => ({ offset: k.t, "--vc": k.c }));
  if (frames[0].offset > 0) frames.unshift({ offset: 0, "--vc": keys[0].c });
  if (frames[frames.length - 1].offset < 1) frames.push({ offset: 1, "--vc": keys[keys.length - 1].c });
  return frames;
}

/** Where one particle strays within its curves' spread, -1 to 1 per property: the same every time it's drawn. */
export function particleJitter(layer: Pick<VfxLayer, "id">, index: number): Record<CurveProp, number> {
  return curveJitter(`${layer.id}:${index}:curves`);
}

/**
 * How far one play of a layer strays within its curves' spread, -1 to 1 per property. The same seed
 * gives the same amounts (so a play on the map looks alike on every screen); no seed: a fresh roll.
 */
export function curveJitter(seed?: string): Record<CurveProp, number> {
  const rand = seed === undefined ? Math.random : seeded(seed);
  return Object.fromEntries(CURVE_KEYS.map((p) => [p, Math.round((rand() * 2 - 1) * 1000) / 1000])) as Record<CurveProp, number>;
}

/** Whether any key of the curves has a variance (spread), so each play can differ. */
export const hasSpread = (curves: LayerCurves | undefined) => !!curves && CURVE_KEYS.some((p) => curves[p]?.some((k) => k.spread));

/**
 * One particle's life, as the particle layer draws it (vfx.css, VfxView.tsx): seconds it lives, and
 * when it starts (negative: already part-way through, so a looping layer is full when it appears).
 * Particle curves play over this, so each particle follows them from its own birth to its own end.
 */
export function particleLife(layer: Pick<VfxLayer, "speed" | "type" | "size">, spot: Pick<ParticleSpot, "delay" | "scale" | "life">, once: boolean): { seconds: number; delay: number } {
  const dur = loopSeconds(layer);
  return {
    seconds: Math.round(dur * (spot.life ?? (0.8 + spot.scale * 0.3)) * 1000) / 1000,
    delay: once ? spot.delay * dur * 0.25 : -spot.delay * dur,
  };
}

/** Seconds one pass of a layer's curves takes: its own length, else the one-time VFX's play time, else DEFAULT_CURVE_SECONDS. */
export function curveSeconds(layer: Pick<VfxLayer, "curves">, once: boolean, playMs: number): number {
  if (layer.curves?.seconds) return layer.curves.seconds;
  return once ? playMs / 1000 : DEFAULT_CURVE_SECONDS;
}

export interface VfxDef {
  name: string;
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
  /** Drawn in order: later layers on top. */
  layers: VfxLayer[];
  /**
   * The Effects (library ids) it plays on: status Effects, and Dice effects (on a die or slotted on a
   * Page as an On Use effect), which play it once each time they go off, whatever `play` says.
   */
  statuses: string[];
  /** Dice effects: play it on the one the die went off against ("them"). Missing: on the die's owner. */
  target?: "them";
  /** When it plays (PLAY_OPTIONS): the whole time, or once when something happens to the Effect. */
  play: VfxPlay;
  /** More stacks: more particles and a stronger look, up to FULL_STACKS. */
  scaleWithStacks?: boolean;
  /** Shakes the map and/or flashes it a color each time the VFX plays once. Missing: neither. */
  screen?: ScreenFx;
  /** What it's for (the VFX Studio's shelf and its preview scene). Missing: guessed by kindOf (shared/vfxStudio.ts). */
  kind?: VfxKind;
  /**
   * Attack VFX on a Page or Weapon: play on each die as it lands in the clash animation (by its kind,
   * from `variants`) instead of once as the Page is used. Missing: once, as before.
   */
  perHit?: boolean;
  /** Attack sets: a look per die kind and outcome, each the base with a few changes or a look of its own (shared/vfxStudio.ts). */
  variants?: Partial<Record<VariantKey, VfxVariant>>;
  /** Board layers grow with the damage of the hit they play for, up to this many times their size (1.1 to MAX_GROW). Missing: they don't. */
  grow?: number;
  /** E.G.O. VFX: the cinematic that plays before the Page resolves (Game setting "E.G.O. cinematics"). */
  cinematic?: Cinematic;
  updatedAt?: number;
}

/** What a VFX is for. It sets the preview scene and where the shelf files it; it never limits where it plays. */
export type VfxKind = "attack" | "outcome" | "ego" | "item" | "status" | "passive" | "map" | "move";
/** Die kinds and clash outcomes an Attack set can have its own look for. */
export type VariantKey = "slash" | "pierce" | "blunt" | "block" | "evade" | "counter" | "won" | "crit" | "stagger" | "ko";

/**
 * One die kind's or outcome's look in an Attack set: the base VFX with a few changes, or (`own`)
 * layers of its own. Missing from `variants`: the base look as it is.
 */
export interface VfxVariant {
  /** Layers of its own instead of the base's. */
  own?: VfxLayer[];
  /** No VFX at all for this one. */
  off?: boolean;
  /** Shifts every color's hue, in degrees. */
  hue?: number;
  /** Multiplies every layer's size. */
  scale?: number;
  /** Strike layers take this look. */
  strike?: StrikeStyle;
  /** Travel layers take this path. */
  path?: TravelPath;
  /** Strike layers cut along the line from the attacker. */
  follow?: boolean;
  /** Text layers say this (and a Text layer is added if there's none). */
  text?: string;
  /** Screen shake, replacing the base's. */
  shake?: number;
  /** Hit-stop in ms, replacing the base's. */
  hitStop?: number;
}

/** An E.G.O. activation's cinematic: the map dims, a portrait band sweeps in with the Page's name and a line, then the Page resolves. */
export interface Cinematic {
  /** How long it plays, in seconds (MIN_CINEMATIC_SECONDS to MAX_CINEMATIC_SECONDS). */
  seconds: number;
  /** Where the band comes in from. */
  from: "left" | "right" | "top";
  /** The band's tilt, in degrees. */
  tilt: number;
  /** The band's main color, its fade color and its edge color. */
  colors: [string, string, string];
  /** Speed lines across the band. */
  lines: boolean;
  /** How dark the map goes behind it, 0 to MAX_DIM. */
  dim: number;
  /** The title. Missing: the Page's name. */
  title?: string;
  /** A line the character says. Missing: none. */
  line?: string;
  /** A picture for the cut-in. Missing: the character's portrait. */
  image?: string;
  /** The title's lettering. Missing: the theme's. */
  font?: "brush" | "stencil";
}

export const MAX_GROW = 3;
export const MAX_TEXT = 24;
export const MAX_HIT_STOP = 300;
export const MIN_CINEMATIC_SECONDS = 1;
export const MAX_CINEMATIC_SECONDS = 4;
export const MAX_DECAL_ROUNDS = 10;
/** At most this many marks on a map at once: the oldest goes first. */
export const MAX_DECALS = 12;
/** Biggest Area or Rain layer, in tiles out from the middle. */
export const MAX_AREA_TILES = 5;

/** A VFX's effect on the whole map when it plays once. Never while a "whole time" VFX simply stays on. */
export interface ScreenFx {
  /** How hard the map shakes, 0.1 to MAX_SHAKE. Missing: no shake. */
  shake?: number;
  /** "#rrggbb": the color the map flashes. Missing: no flash. */
  flash?: string;
  /** How strong the flash is, up to MAX_FLASH. */
  flashOpacity?: number;
  /** Darkens the whole map for a moment (a boss's big move), up to MAX_DIM. Missing: no dimming. */
  dim?: number;
  /** Hit-stop: the map freezes this many ms before the hit lands (Strike layers wait for it), up to MAX_HIT_STOP. Missing: none. */
  hitStop?: number;
}

export const MAX_SHAKE = 10;
/** Flashes never go fully solid, so they can't blind anyone. */
export const MAX_FLASH = 0.7;
export const SHAKE_MS = 450;
/** The map is never dimmed all the way to black. */
export const MAX_DIM = 0.8;
export const DIM_MS = 1400;
export const FLASH_MS = 420;

/** Layers in one VFX. It was 6; the Studio's weight meter (shared/vfxStudio.ts) keeps bigger ones in check. */
export const MAX_LAYERS = 12;
export const MAX_PARTICLES = 60;
/** Biggest size (and motion strength) a layer can have. */
export const MAX_SIZE = 10;
/** Fastest a layer can play. 0 holds it still. */
export const MAX_SPEED = 10;
/** Longest a Motion layer can be set to move for, in seconds. */
export const MAX_MOTION_SECONDS = 30;
export const MAX_STATUSES = 40;
/** A token plays at most this many VFX at once, so a pile of Effects can't slow the board down. */
export const MAX_VFX_PER_TOKEN = 4;
/** Stacks at which a VFX that grows with stacks looks its strongest. */
export const FULL_STACKS = 10;
/** How long a "When gained" VFX plays, at speed 1. */
export const GAIN_MS = 1600;

export const PLAY_OPTIONS: { value: VfxPlay; label: string; short: string }[] = [
  { value: "loop", label: "The whole time it's on", short: "While on" },
  { value: "gain", label: "When gained", short: "When gained" },
  { value: "proc", label: "When it goes off", short: "When it goes off" },
  { value: "end", label: "When it wears off", short: "When it wears off" },
  { value: "clash", label: "When a clash starts", short: "When a clash starts" },
];
export const playLabel = (play: VfxPlay) => PLAY_OPTIONS.find((p) => p.value === play)!.short;

export const LAYER_TYPES: { value: VfxLayerType; label: string; hint: string }[] = [
  { value: "aura", label: "Aura", hint: "A glow or ring around the character" },
  { value: "particles", label: "Particles", hint: "Flames, sparks, bubbles or drops" },
  { value: "tint", label: "Tint", hint: "Colors the character" },
  { value: "icon", label: "Icon", hint: "A symbol or emoji on the token" },
  { value: "motion", label: "Motion", hint: "Makes the token shake, bob or throb" },
  { value: "travel", label: "Travel", hint: "On the map: flies from the user to the target (Pages and Dice effects)" },
  { value: "strike", label: "Strike", hint: "On the map: a big slash, impact or shockwave over the character" },
  { value: "text", label: "Text", hint: "On the map: a word stamped over the character (CRITICAL!)" },
  { value: "area", label: "Area", hint: "On the map: fills tiles around the target (a fire field, a poison pool)" },
  { value: "rain", label: "Rain", hint: "On the map: arrows, meteors or debris falling over an area" },
  { value: "decal", label: "Mark", hint: "On the map: a scorch, crater or splatter that stays for a few rounds" },
  { value: "afterimage", label: "Afterimage", hint: "On the map: fading copies trailing behind the character (dodges, dashes)" },
  { value: "sound", label: "Sound", hint: "Plays a sound from a link, on screens with sound on" },
  { value: "weather", label: "Weather", hint: "Over the whole map, set on a map: rain, snow, ash, embers or fog" },
];
export const AREA_SHAPES: { value: AreaShape; label: string }[] = [
  { value: "circle", label: "Round" },
  { value: "square", label: "Square" },
];
export const DECAL_MARKS: { value: DecalMark; label: string }[] = [
  { value: "scorch", label: "Scorch" },
  { value: "crater", label: "Crater" },
  { value: "splatter", label: "Splatter" },
  { value: "frost", label: "Frost" },
  { value: "rune", label: "Rune" },
];
export const WEATHER_KINDS: { value: WeatherKind; label: string }[] = [
  { value: "rain", label: "Rain" },
  { value: "snow", label: "Snow" },
  { value: "ash", label: "Ash" },
  { value: "embers", label: "Embers" },
  { value: "fog", label: "Fog" },
];
export const TRAVEL_PATHS: { value: TravelPath; label: string }[] = [
  { value: "bolt", label: "Bolt (arrow, bullet, fireball)" },
  { value: "beam", label: "Beam" },
  { value: "wave", label: "Slash wave" },
  { value: "lob", label: "Lobbed (grenade, thrown axe)" },
  { value: "chain", label: "Chain lightning" },
];
export const STRIKE_STYLES: { value: StrikeStyle; label: string }[] = [
  { value: "slash", label: "Slash" },
  { value: "cross", label: "Cross slash" },
  { value: "claw", label: "Claw marks" },
  { value: "impact", label: "Big impact" },
  { value: "shockwave", label: "Shockwave" },
  { value: "pillar", label: "Pillar of light" },
];
/** Layers drawn on the map, not on a token. */
export const BOARD_LAYER_TYPES: VfxLayerType[] = ["travel", "strike", "text", "area", "rain", "decal", "afterimage"];
export const isBoardLayer = (l: Pick<VfxLayer, "type">) => BOARD_LAYER_TYPES.includes(l.type);
/** Layers drawn neither on a token nor on the map: sounds, and weather (drawn over a whole map that has it). */
export const isOffTokenLayer = (l: Pick<VfxLayer, "type">) => isBoardLayer(l) || l.type === "sound" || l.type === "weather";
export const hasBoardLayers = (def: Pick<VfxDef, "layers">) => def.layers.some(isBoardLayer);
/** How long a Strike layer plays, in ms (Speed 1: 700 ms; faster is shorter). */
export function strikeMs(l: Pick<VfxLayer, "speed">): number {
  return Math.round(700 / Math.max(0.25, l.speed || 1));
}
/** How long a Travel layer takes to arrive over some tiles, in ms (Speed 1: 90 ms a tile, at least 220 ms). A beam is there at once. */
export function travelMs(l: Pick<VfxLayer, "speed" | "path">, tiles: number): number {
  if (l.path === "beam") return 0;
  return Math.round(Math.max(220, 90 * tiles) / Math.max(0.25, l.speed || 1));
}
/** How long a Travel layer is seen in all, arriving and its landing burst (or a beam's flash). */
export function travelTotalMs(l: Pick<VfxLayer, "speed" | "path" | "impact">, tiles: number): number {
  return travelMs(l, tiles) + (l.path === "beam" || l.path === "chain" ? strikeMs(l) : l.impact ? Math.round(strikeMs(l) * 0.8) : 0);
}
export const AURA_STYLES: { value: AuraStyle; label: string }[] = [
  { value: "glow", label: "Soft glow" },
  { value: "ripple", label: "Ripples" },
  { value: "ring", label: "Spinning ring" },
];
export const PARTICLE_SHAPES: { value: ParticleShape; label: string }[] = [
  { value: "dot", label: "Dots" },
  { value: "spark", label: "Sparks" },
  { value: "flame", label: "Flames" },
  { value: "bubble", label: "Bubbles" },
  { value: "star", label: "Stars" },
  { value: "drop", label: "Drops" },
  { value: "glyph", label: "Symbol" },
  { value: "image", label: "Your image" },
];
export const PARTICLE_FLOWS: { value: ParticleFlow; label: string }[] = [
  { value: "rise", label: "Rise" },
  { value: "fall", label: "Fall" },
  { value: "orbit", label: "Circle around" },
  { value: "burst", label: "Burst out" },
  { value: "swirl", label: "Swirl up" },
  { value: "custom", label: "Custom (no movement)" },
];
export const TINT_STYLES: { value: TintStyle; label: string }[] = [
  { value: "steady", label: "Steady" },
  { value: "pulse", label: "Pulsing" },
  { value: "flicker", label: "Flickering" },
];
export const MOTIONS: { value: MotionKind; label: string }[] = [
  { value: "shake", label: "Shake" },
  { value: "bob", label: "Bob" },
  { value: "sway", label: "Sway" },
  { value: "throb", label: "Throb" },
];
export const ICON_SPOTS: { value: IconSpot; label: string }[] = [
  { value: "top", label: "Above" },
  { value: "topRight", label: "Top corner" },
  { value: "bottomRight", label: "Bottom corner" },
  { value: "center", label: "Middle" },
];

/** Status effect VFX play in every game now (it was a Game setting, shared/gameSettings.ts RETIRED_SETTINGS). */
export function statusVfxOn(_game?: GameDoc): boolean {
  return true;
}

// ---- Making and cleaning ----

/** A new layer of a type, with a look that works straight away. */
export function newLayer(type: VfxLayerType, color = "#ff8a3d"): VfxLayer {
  const base: VfxLayer = { id: newId(), type, color, size: 1, speed: 1, opacity: 0.8 };
  switch (type) {
    case "aura":
      return { ...base, aura: "glow" };
    case "particles":
      return { ...base, shape: "dot", flow: "rise", count: 8, opacity: 0.9 };
    case "tint":
      return { ...base, tint: "pulse", opacity: 0.35 };
    case "icon":
      return { ...base, glyph: "✦", spot: "topRight", opacity: 1 };
    case "motion":
      return { ...base, motion: "shake" };
    case "travel":
      return { ...base, path: "bolt", impact: true, color2: "#fff3c4", opacity: 1, speed: 1.5 };
    case "strike":
      return { ...base, strike: "slash", color: "#ffffff", color2: "#ff3d3d", opacity: 1, size: 1.5, speed: 1.4 };
    case "text":
      return { ...base, text: "CRITICAL!", color: "#fff6d8", color2: "#ff8a3d", opacity: 1, size: 1.2 };
    case "area":
      return { ...base, area: "circle", color: "#ff6a1a", color2: "#ffd27a", opacity: 0.7, size: 1.5, length: 2 };
    case "rain":
      return { ...base, color: "#e7e2c8", count: 16, opacity: 0.9, size: 1.5 };
    case "decal":
      return { ...base, mark: "scorch", color: "#1a120b", opacity: 0.8, size: 1, rounds: 2 };
    case "afterimage":
      return { ...base, color: "#8fb0d9", count: 3, opacity: 0.6 };
    case "sound":
      return { ...base, opacity: 0.8 };
    case "weather":
      return { ...base, weather: "rain", color: "#cfe3ff", count: 40, opacity: 0.6 };
  }
}

export function blankVfx(name = "New VFX"): VfxDef {
  return { name, layers: [newLayer("aura")], statuses: [], play: "loop" };
}

const oneOf = <T extends string>(v: unknown, options: { value: T }[], d: T): T => options.find((o) => o.value === v)?.value ?? d;
const num = (v: unknown, min: number, max: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : d;
};
const HEX = /^#[0-9a-f]{6}$/i;
const color = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : d);
/**
 * Only https download links are kept as particle images; anything else is dropped. Quotes, brackets
 * and backslashes are refused too, since the link goes into a CSS url().
 */
export function cleanImageUrl(v: unknown): string | undefined {
  return typeof v === "string" && /^https:\/\/[^\s"'()\\]+$/.test(v) && v.length <= 2000 ? v : undefined;
}
/** At most 2 characters as people see them: one emoji (even a joined one) or two letters. */
export function cleanGlyph(v: unknown, d = "✦"): string {
  const s = String(v ?? "").trim();
  if (!s) return d;
  const parts =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment)
      : Array.from(s);
  return parts.slice(0, 2).join("").trim().slice(0, 16) || d;
}

/** A Text layer's words: one line, at most MAX_TEXT characters. */
export function cleanText(v: unknown, d = "CRITICAL!"): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  return s || d;
}

export function cleanLayer(raw: unknown): VfxLayer {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<VfxLayer>;
  const type = oneOf(r.type, LAYER_TYPES, "aura");
  const l: VfxLayer = {
    id: String(r.id || newId()).slice(0, 40),
    type,
    color: color(r.color, "#ff8a3d"),
    size: num(r.size, 0, MAX_SIZE, 1),
    speed: num(r.speed, 0, MAX_SPEED, 1),
    opacity: num(r.opacity, 0, 1, 0.8),
  };
  if (type === "aura") l.aura = oneOf(r.aura, AURA_STYLES, "glow");
  if (type === "particles") {
    l.shape = oneOf(r.shape, PARTICLE_SHAPES, "dot");
    l.flow = oneOf(r.flow, PARTICLE_FLOWS, "rise");
    l.count = Math.round(num(r.count, 1, MAX_PARTICLES, 8));
    if (r.color2 && HEX.test(String(r.color2))) l.color2 = color(r.color2, l.color);
    if (l.shape === "glyph") l.glyph = cleanGlyph(r.glyph);
    if (l.shape === "image") {
      const image = cleanImageUrl(r.image);
      // No picture (or a bad link): plain dots, so the layer still shows something.
      if (image) l.image = image;
      else l.shape = "dot";
    }
    const emitter = cleanEmitter(r.emitter);
    if (emitter) l.emitter = emitter;
    if (l.shape === "spark") {
      const trail = num(r.trail, 0, MAX_TRAIL, 0);
      if (trail > 0) l.trail = Math.max(0.1, trail);
    }
  }
  if (type !== "motion" && type !== "travel" && type !== "strike") {
    const colors = isOffTokenLayer(l) ? undefined : cleanColors(r.colors);
    if (colors && !(type === "particles" && l.shape === "image")) l.colors = colors;
    const len = num(r.length, 0, MAX_LAYER_SECONDS, 0);
    if (len > 0) l.length = Math.max(0.1, len);
  }
  const delay = num(r.delay, 0, MAX_LAYER_SECONDS, 0);
  if (delay > 0) l.delay = delay;
  if (type === "tint") l.tint = oneOf(r.tint, TINT_STYLES, "pulse");
  if (type === "icon") {
    l.glyph = cleanGlyph(r.glyph);
    l.spot = oneOf(r.spot, ICON_SPOTS, "topRight");
  }
  if (type === "travel" || type === "strike") {
    if (r.color2 && HEX.test(String(r.color2))) l.color2 = color(r.color2, l.color);
    if (type === "travel") {
      l.path = oneOf(r.path, TRAVEL_PATHS, "bolt");
      if (r.impact === true) l.impact = true;
      const trail = num(r.trail, 0, MAX_TRAIL, 0);
      if (trail > 0) l.trail = Math.max(0.1, trail);
    } else {
      l.strike = oneOf(r.strike, STRIKE_STYLES, "slash");
      if (r.angle !== undefined && Number.isFinite(Number(r.angle))) l.angle = Math.round(num(r.angle, -180, 180, 0));
      if (r.follow === true) l.follow = true;
    }
  }
  if (type === "text" || type === "area" || type === "rain") {
    if (r.color2 && HEX.test(String(r.color2))) l.color2 = color(r.color2, l.color);
  }
  if (type === "text") l.text = cleanText(r.text);
  if (type === "area") {
    l.area = oneOf(r.area, AREA_SHAPES, "circle");
    l.size = Math.min(MAX_AREA_TILES, l.size);
  }
  if (type === "rain" || type === "afterimage" || type === "weather") {
    const max = type === "afterimage" ? 6 : MAX_PARTICLES;
    l.count = Math.round(num(r.count, 1, max, type === "afterimage" ? 3 : 16));
  }
  if (type === "rain") l.size = Math.min(MAX_AREA_TILES, l.size);
  if (type === "decal") {
    l.mark = oneOf(r.mark, DECAL_MARKS, "scorch");
    const rounds = Math.round(num(r.rounds, 0, MAX_DECAL_ROUNDS, 0));
    if (rounds > 0) l.rounds = rounds;
  }
  if (type === "sound") {
    const link = cleanImageUrl(r.sound);
    if (link) l.sound = link;
  }
  if (type === "weather") l.weather = oneOf(r.weather, WEATHER_KINDS, "rain");
  if (type === "motion") {
    l.motion = oneOf(r.motion, MOTIONS, "shake");
    const d = num(r.duration, 0, MAX_MOTION_SECONDS, 0);
    if (d > 0) l.duration = Math.max(0.1, d);
  } else if (type !== "sound") {
    // Every layer but Motion (it moves the token itself) and Sound can have curves: token layers,
    // map layers (the whole layer over one pass) and weather (looping over the whole map).
    const curves = cleanCurves(r.curves);
    // Particles and Rain follow their curves over each one's own life, so a length doesn't apply.
    if (curves && (type === "particles" || type === "rain")) delete curves.seconds;
    if (curves) l.curves = curves;
  }
  return l;
}

/** Color over time as it may be saved: 2 to MAX_COLOR_KEYS colors, in time order. Undefined otherwise. */
export function cleanColors(raw: unknown): ColorKey[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const keys: ColorKey[] = [];
  for (const k of raw.slice(0, MAX_COLOR_KEYS * 2)) {
    const r = (k && typeof k === "object" ? k : {}) as Partial<ColorKey>;
    if (typeof r.c !== "string" || !HEX.test(r.c)) continue;
    const t = Math.round(num(r.t, 0, 1, 0) * 1000) / 1000;
    if (keys.some((x) => x.t === t)) continue;
    keys.push({ t, c: r.c.toLowerCase() });
  }
  keys.sort((a, b) => a.t - b.t);
  return keys.length >= 2 ? keys.slice(0, MAX_COLOR_KEYS) : undefined;
}

/** Emitter settings as they may be saved: only ones that change something. Undefined when none do. */
export function cleanEmitter(raw: unknown): Emitter | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const e: Emitter = {};
  const has = (k: string) => r[k] !== undefined && r[k] !== null && Number.isFinite(Number(r[k]));
  if (has("width")) e.width = num(r.width, 0, MAX_EMITTER_WIDTH, 1);
  if (has("dir")) e.dir = ((Math.round(num(r.dir, -720, 720, 0)) % 360) + 360) % 360;
  if (has("cone")) e.cone = Math.round(num(r.cone, 0, 360, 360));
  if (has("gravity") && Number(r.gravity) !== 0) e.gravity = num(r.gravity, -MAX_GRAVITY, MAX_GRAVITY, 0);
  if (has("spin") && Number(r.spin) !== 0) e.spin = num(r.spin, -MAX_SPIN, MAX_SPIN, 0);
  if (has("sizeVar")) e.sizeVar = num(r.sizeVar, 0, 1, DEFAULT_SIZE_VAR);
  if (has("lifeVar")) e.lifeVar = num(r.lifeVar, 0, 1, 0);
  if (e.dir === 0 && e.cone === undefined) delete e.dir;
  if (e.cone === 360 && !e.dir) delete e.cone;
  return Object.keys(e).length ? e : undefined;
}

/** Screen shake and flash as they may be saved. Undefined when there's neither. */
export function cleanScreen(raw: unknown): ScreenFx | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: ScreenFx = {};
  const shake = num(r.shake, 0, MAX_SHAKE, 0);
  if (shake > 0) out.shake = Math.max(0.1, shake);
  if (typeof r.flash === "string" && HEX.test(r.flash)) {
    out.flash = r.flash.toLowerCase();
    out.flashOpacity = Math.max(0.05, num(r.flashOpacity, 0, MAX_FLASH, 0.4));
  }
  const dim = num(r.dim, 0, MAX_DIM, 0);
  if (dim > 0) out.dim = Math.max(0.05, dim);
  const hitStop = Math.round(num(r.hitStop, 0, MAX_HIT_STOP, 0));
  if (hitStop > 0) out.hitStop = hitStop;
  return Object.keys(out).length ? out : undefined;
}

/** A VFX as it may be saved: only known pieces, sensible numbers, and limits on size. */
export function cleanVfx(raw: unknown): VfxDef {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<VfxDef>;
  const layers = (Array.isArray(r.layers) ? r.layers : []).slice(0, MAX_LAYERS).map(cleanLayer);
  // One motion at a time: two would fight over the token.
  const firstMotion = layers.findIndex((l) => l.type === "motion");
  const def: VfxDef = {
    name: String(r.name ?? "").slice(0, 60),
    layers: layers.filter((l, i) => l.type !== "motion" || i === firstMotion),
    statuses: [...new Set((Array.isArray(r.statuses) ? r.statuses : []).map((s) => String(s).slice(0, 80)).filter(Boolean))].slice(0, MAX_STATUSES),
    play: oneOf(r.play, PLAY_OPTIONS, "loop"),
  };
  if (r.scaleWithStacks === true) def.scaleWithStacks = true;
  const screen = cleanScreen(r.screen);
  if (screen) def.screen = screen;
  if (r.target === "them") def.target = "them";
  const kind = VFX_KINDS.find((k) => k === r.kind);
  if (kind) def.kind = kind;
  if (r.perHit === true) def.perHit = true;
  const variants = cleanVariants(r.variants);
  if (variants) def.variants = variants;
  const grow = num(r.grow, 0, MAX_GROW, 0);
  if (grow > 1) def.grow = Math.max(1.1, grow);
  const cinematic = cleanCinematic(r.cinematic);
  if (cinematic) def.cinematic = cinematic;
  if (r.updatedAt) def.updatedAt = Number(r.updatedAt) || 0;
  return keepCredit(def, r);
}

export const VFX_KINDS: VfxKind[] = ["attack", "outcome", "ego", "item", "status", "passive", "map", "move"];
export const VARIANT_KEYS: VariantKey[] = ["slash", "pierce", "blunt", "block", "evade", "counter", "won", "crit", "stagger", "ko"];

/** An Attack set's variants as they may be saved: known keys, each with only the changes it makes. Undefined when there are none. */
export function cleanVariants(raw: unknown): Partial<Record<VariantKey, VfxVariant>> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Partial<Record<VariantKey, VfxVariant>> = {};
  for (const key of VARIANT_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (!v || typeof v !== "object") continue;
    const r = v as Partial<VfxVariant>;
    const c: VfxVariant = {};
    if (r.off === true) c.off = true;
    else if (Array.isArray(r.own) && r.own.length) {
      const own = r.own.slice(0, MAX_LAYERS).map(cleanLayer);
      const firstMotion = own.findIndex((l) => l.type === "motion");
      c.own = own.filter((l, i) => l.type !== "motion" || i === firstMotion);
    } else {
      const hue = Math.round(num(r.hue, -180, 180, 0));
      if (hue) c.hue = hue;
      const scale = num(r.scale, 0.25, 4, 1);
      if (scale !== 1) c.scale = scale;
      if (r.strike) c.strike = oneOf(r.strike, STRIKE_STYLES, "slash");
      if (r.path) c.path = oneOf(r.path, TRAVEL_PATHS, "bolt");
      if (r.follow === true) c.follow = true;
      if (typeof r.text === "string" && r.text.trim()) c.text = cleanText(r.text);
      if (r.shake !== undefined && Number.isFinite(Number(r.shake))) c.shake = num(r.shake, 0, MAX_SHAKE, 0);
      if (r.hitStop !== undefined && Number.isFinite(Number(r.hitStop))) c.hitStop = Math.round(num(r.hitStop, 0, MAX_HIT_STOP, 0));
    }
    if (Object.keys(c).length) out[key] = c;
  }
  return Object.keys(out).length ? out : undefined;
}

export const CINEMATIC_DEFAULT: Cinematic = { seconds: 2.6, from: "right", tilt: -8, colors: ["#d4213d", "#7a0f20", "#f3d9a4"], lines: true, dim: 0.7 };

/** A cinematic as it may be saved. Undefined when there's none. */
export function cleanCinematic(raw: unknown): Cinematic | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<Cinematic>;
  const d = CINEMATIC_DEFAULT;
  const colors = Array.isArray(r.colors) ? r.colors : [];
  const c: Cinematic = {
    seconds: num(r.seconds, MIN_CINEMATIC_SECONDS, MAX_CINEMATIC_SECONDS, d.seconds),
    from: r.from === "left" || r.from === "top" ? r.from : "right",
    tilt: Math.round(num(r.tilt, -30, 30, d.tilt)),
    colors: [color(colors[0], d.colors[0]), color(colors[1], d.colors[1]), color(colors[2], d.colors[2])],
    lines: r.lines !== false,
    dim: num(r.dim, 0, MAX_DIM, d.dim),
  };
  if (typeof r.title === "string" && r.title.trim()) c.title = r.title.trim().slice(0, 40);
  if (typeof r.line === "string" && r.line.trim()) c.line = r.line.trim().slice(0, 80);
  const image = cleanImageUrl(r.image);
  if (image) c.image = image;
  if (r.font === "brush" || r.font === "stencil") c.font = r.font;
  return c;
}

/** A "#rrggbb" color turned around the color wheel by some degrees. */
export function shiftHue(hex: string, deg: number): string {
  if (!deg) return hex;
  const n = parseInt(hex.slice(1), 16);
  let r = ((n >> 16) & 255) / 255;
  let g = ((n >> 8) & 255) / 255;
  let b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  }
  h = (((h * 60 + deg) % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Every color in a layer turned around the color wheel. */
export function recolorLayer(l: VfxLayer, deg: number): VfxLayer {
  if (!deg) return l;
  const out: VfxLayer = { ...l, color: shiftHue(l.color, deg) };
  if (l.color2) out.color2 = shiftHue(l.color2, deg);
  if (l.colors) out.colors = l.colors.map((k) => ({ ...k, c: shiftHue(k.c, deg) }));
  return out;
}

/** A VFX with every color turned (Quick recolor on a Page). */
export function recolorVfx(def: VfxDef, deg: number): VfxDef {
  return deg ? { ...def, layers: def.layers.map((l) => recolorLayer(l, deg)) } : def;
}

/** A copy to change without touching the original: new layer ids, and it plays on nothing yet. */
export function copyVfx(def: VfxDef, name = `${def.name} (copy)`): VfxDef {
  return cleanVfx({ ...def, name: name.slice(0, 60), statuses: [], layers: def.layers.map((l) => ({ ...l, id: newId() })) });
}

/** Turns playing on one status Effect on or off. */
export function linkStatus(def: VfxDef, statusId: string, on: boolean): VfxDef {
  const has = def.statuses.includes(statusId);
  if (on === has) return def;
  if (on && def.statuses.length >= MAX_STATUSES) return def;
  return { ...def, statuses: on ? [...def.statuses, statusId] : def.statuses.filter((s) => s !== statusId) };
}

/** Moves a layer one place up (later, drawn on top) or down. */
export function moveLayer(def: VfxDef, layerId: string, dir: -1 | 1): VfxDef {
  const i = def.layers.findIndex((l) => l.id === layerId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= def.layers.length) return def;
  const layers = [...def.layers];
  [layers[i], layers[j]] = [layers[j], layers[i]];
  return { ...def, layers };
}

// ---- Starting points ----

const L = (type: VfxLayerType, extra: Partial<VfxLayer>): VfxLayer => ({ ...newLayer(type), ...extra });

/** Ready-made looks to start from in the VFX editor. Picking one copies it into the game's library. */
export const VFX_TEMPLATES: { key: string; name: string; make: () => VfxDef }[] = [
  {
    key: "flames",
    name: "Flames",
    make: () => ({
      name: "Flames",
      play: "loop",
      scaleWithStacks: true,
      statuses: [],
      layers: [
        L("aura", { aura: "glow", color: "#ff6a1a", opacity: 0.6 }),
        L("particles", { shape: "flame", flow: "rise", color: "#ff8a3d", color2: "#ffd23d", count: 14, speed: 1.2, size: 1.5 }),
      ],
    }),
  },
  {
    key: "bleed",
    name: "Bleeding",
    make: () => ({
      name: "Bleeding",
      play: "loop",
      scaleWithStacks: true,
      statuses: [],
      layers: [L("particles", { shape: "drop", flow: "fall", color: "#c1121f", color2: "#7a0b12", count: 6, speed: 0.8 }), L("tint", { tint: "pulse", color: "#c1121f", opacity: 0.25 })],
    }),
  },
  {
    key: "frost",
    name: "Frost",
    make: () => ({
      name: "Frost",
      play: "loop",
      statuses: [],
      layers: [
        L("tint", { tint: "steady", color: "#8fd8ff", opacity: 0.3 }),
        L("particles", { shape: "glyph", glyph: "❄", flow: "fall", color: "#dff4ff", count: 6, speed: 0.6, size: 0.8 }),
      ],
    }),
  },
  {
    key: "poison",
    name: "Poison",
    make: () => ({
      name: "Poison",
      play: "loop",
      scaleWithStacks: true,
      statuses: [],
      layers: [L("particles", { shape: "bubble", flow: "rise", color: "#7bd64a", color2: "#b05cff", count: 8, speed: 0.7 }), L("tint", { tint: "pulse", color: "#5fbf2f", opacity: 0.3 })],
    }),
  },
  {
    key: "shield",
    name: "Shield",
    make: () => ({ name: "Shield", play: "loop", statuses: [], layers: [L("aura", { aura: "ring", color: "#63b8ff", opacity: 0.9, size: 1.1 }), L("aura", { aura: "glow", color: "#63b8ff", opacity: 0.5 })] }),
  },
  {
    key: "charge",
    name: "Charge",
    make: () => ({
      name: "Charge",
      play: "loop",
      scaleWithStacks: true,
      statuses: [],
      layers: [L("particles", { shape: "spark", flow: "orbit", color: "#ffe14d", color2: "#ffffff", count: 6, speed: 1.6 }), L("motion", { motion: "shake", size: 0.5 })],
    }),
  },
  {
    key: "sparkle",
    name: "Blessing",
    make: () => ({ name: "Blessing", play: "loop", statuses: [], layers: [L("particles", { shape: "star", flow: "swirl", color: "#ffe9a8", color2: "#fff7e0", count: 8, speed: 0.8 }), L("aura", { aura: "glow", color: "#ffd86b", opacity: 0.45 })] }),
  },
  {
    key: "hit",
    name: "Impact burst",
    make: () => ({ name: "Impact burst", play: "proc", statuses: [], layers: [L("particles", { shape: "spark", flow: "burst", color: "#ffffff", color2: "#ff5a5a", count: 14, speed: 1.4 }), L("aura", { aura: "ripple", color: "#ff5a5a" })] }),
  },
  {
    key: "dread",
    name: "Dread",
    make: () => ({ name: "Dread", play: "loop", statuses: [], layers: [L("tint", { tint: "flicker", color: "#2b0a3d", opacity: 0.45 }), L("particles", { shape: "dot", flow: "rise", color: "#3a1a4f", color2: "#000000", count: 10, size: 1.6, speed: 0.5, opacity: 0.6 }), L("motion", { motion: "sway", size: 0.6 })] }),
  },  // Board VFX for Pages and Dice effects: they play on the map, from the user to the target.
  {
    key: "bigSlash",
    name: "Big slash",
    make: () => ({ name: "Big slash", play: "proc", target: "them", statuses: [], screen: { shake: 2 }, layers: [L("strike", { strike: "slash", color: "#ffffff", color2: "#ff3d3d", size: 1.8, speed: 1.4 }), L("particles", { shape: "spark", flow: "burst", color: "#ffffff", color2: "#ff9a9a", count: 10, speed: 1.6, trail: 1.5 })] }),
  },
  {
    key: "crossSlash",
    name: "Cross slash",
    make: () => ({ name: "Cross slash", play: "proc", target: "them", statuses: [], screen: { shake: 3, flash: "#ffffff", flashOpacity: 0.2 }, layers: [L("strike", { strike: "cross", color: "#e8f4ff", color2: "#4da3ff", size: 2.2, speed: 1.1 })] }),
  },
  {
    key: "groundSlam",
    name: "Ground slam",
    make: () => ({ name: "Ground slam", play: "proc", target: "them", statuses: [], screen: { shake: 6, flash: "#ffcf8a", flashOpacity: 0.25 }, layers: [L("strike", { strike: "impact", color: "#ffd27a", color2: "#ff6a1a", size: 2.4, speed: 1 }), L("strike", { strike: "shockwave", color: "#ffe3b0", color2: "#ff8a3d", size: 3.2, speed: 0.9, delay: 0.08 }), L("motion", { motion: "shake", size: 1.5, duration: 0.5 })] }),
  },
  {
    key: "fireBolt",
    name: "Fire bolt",
    make: () => ({ name: "Fire bolt", play: "proc", statuses: [], layers: [L("travel", { path: "bolt", impact: true, color: "#ff8a3d", color2: "#ffd23d", size: 1.4, speed: 1.4, trail: 2 })] }),
  },
  {
    key: "arrow",
    name: "Arrow",
    make: () => ({ name: "Arrow", play: "proc", statuses: [], layers: [L("travel", { path: "bolt", impact: undefined, color: "#e8dcc0", color2: "#8a6a3d", size: 0.6, speed: 2.4, trail: 3 })] }),
  },
  {
    key: "thrown",
    name: "Thrown weapon",
    make: () => ({ name: "Thrown weapon", play: "proc", statuses: [], layers: [L("travel", { path: "lob", impact: true, color: "#c9c9c9", color2: "#ffffff", size: 1, speed: 1 })] }),
  },
  {
    key: "lightning",
    name: "Chain lightning",
    make: () => ({ name: "Chain lightning", play: "proc", statuses: [], screen: { flash: "#bfe3ff", flashOpacity: 0.2 }, layers: [L("travel", { path: "chain", color: "#e6f4ff", color2: "#4da3ff", size: 1.2, speed: 1.2 })] }),
  },
  {
    key: "judgement",
    name: "Pillar of light",
    make: () => ({ name: "Pillar of light", play: "proc", target: "them", statuses: [], screen: { dim: 0.5, shake: 2 }, layers: [L("strike", { strike: "pillar", color: "#fff6cf", color2: "#ffd86b", size: 2, speed: 0.8 }), L("strike", { strike: "shockwave", color: "#fff6cf", color2: "#ffd86b", size: 2.2, speed: 0.9, delay: 0.3 })] }),
  },
];

// ---- At the table ----

/** The game's VFX by the status Effect they play on: library id → VFX, by name. */
export function vfxByStatus(library: Record<string, VfxDef> | undefined): Map<string, { id: string; def: VfxDef }[]> {
  const out = new Map<string, { id: string; def: VfxDef }[]>();
  for (const [id, raw] of Object.entries(library ?? {}).sort((a, b) => (a[1].name ?? "").localeCompare(b[1].name ?? "") || a[0].localeCompare(b[0]))) {
    const def = cleanVfx(raw);
    if (def.layers.length === 0) continue;
    for (const s of def.statuses) {
      const list = out.get(s) ?? [];
      list.push({ id, def });
      out.set(s, list);
    }
  }
  return out;
}

export interface TokenVfx {
  /** The VFX's id. */
  id: string;
  def: VfxDef;
  /** The most stacks among the Effects it plays for. */
  stacks: number;
  /** Who it came from (the Page's user, for a VFX played on its target): Strikes that follow the swing cut from there. */
  from?: string;
}

/** Stacks of each automated Effect on a character, by library id (stacks from several givers add up). */
export function stacksByStatus(effects: Effect[] | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of effects ?? []) if (e.defId && e.count > 0) out.set(e.defId, (out.get(e.defId) ?? 0) + e.count);
  return out;
}

/**
 * The looping VFX to play on a character for the Effects on it, each once even when several of its Effects
 * share it, in the order the Effects are listed; at most MAX_VFX_PER_TOKEN.
 */
export function tokenVfx(effects: Effect[] | undefined, byStatus: Map<string, { id: string; def: VfxDef }[]>): TokenVfx[] {
  if (byStatus.size === 0) return [];
  const stacks = stacksByStatus(effects);
  return vfxPlaying(stacks.keys(), byStatus, "loop", stacks);
}

/** Effects (library ids) that are new on a character or have more stacks than before: "When gained" VFX play for these. */
export function gainedStatuses(before: Effect[] | undefined, after: Effect[] | undefined): string[] {
  const was = stacksByStatus(before);
  return [...stacksByStatus(after)].filter(([id, n]) => n > (was.get(id) ?? 0)).map(([id]) => id);
}

/** Effects (library ids) a character had before and has no stacks of now: "When it wears off" VFX play for these. */
export function lostStatuses(before: Effect[] | undefined, after: Effect[] | undefined): string[] {
  const now = stacksByStatus(after);
  return [...stacksByStatus(before).keys()].filter((id) => !now.has(id));
}

/** The VFX that play one way for some Effects, each once, at most MAX_VFX_PER_TOKEN. */
export function vfxPlaying(statusIds: Iterable<string>, byStatus: Map<string, { id: string; def: VfxDef }[]>, play: VfxPlay, stacks: Map<string, number> = new Map()): TokenVfx[] {
  const out = new Map<string, TokenVfx>();
  for (const s of statusIds) {
    for (const v of byStatus.get(s) ?? []) {
      if (v.def.play !== play) continue;
      const n = Math.max(1, stacks.get(s) ?? 1);
      const had = out.get(v.id);
      if (had) had.stacks = Math.max(had.stacks, n);
      else out.set(v.id, { id: v.id, def: v.def, stacks: n });
    }
  }
  return [...out.values()].slice(0, MAX_VFX_PER_TOKEN);
}

/**
 * A VFX played by itself rather than for an Effect (a Page's own VFX, a map item's loop): filed under
 * this key in the lookup (vfxByStatus plus these), and recorded under it when a Page plays it.
 */
export const directVfxKey = (id: string) => `map:${id}`;

export const TARGET_OPTIONS: { value: "me" | "them"; label: string }[] = [
  { value: "me", label: "On the one whose die it is" },
  { value: "them", label: "On the one it goes off against" },
];

/** Status Effects that went off since the last one a screen saw (procs come from shared/combat.ts), by token id. */
export function newProcs(procs: EffectProc[] | undefined, seenUpTo: number): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const p of procs ?? []) {
    if (p.id <= seenUpTo || p.die) continue;
    const set = out.get(p.tokenId) ?? new Set<string>();
    set.add(p.defId);
    out.set(p.tokenId, set);
  }
  return out;
}

/**
 * The VFX to play once for Dice effects that went off since the last one a screen saw, by the token it
 * plays on: the die's owner, or (a VFX set to play on "them") the one it went off against. A VFX set
 * to play on them, for a Dice effect that went off against no one (or someone hidden), doesn't play.
 */
export function dieProcVfx(procs: EffectProc[] | undefined, seenUpTo: number, byStatus: Map<string, { id: string; def: VfxDef }[]>): Map<string, TokenVfx[]> {
  const out = new Map<string, TokenVfx[]>();
  for (const p of procs ?? []) {
    if (p.id <= seenUpTo || !p.die) continue;
    for (const v of byStatus.get(p.defId) ?? []) {
      const on = v.def.target === "them" && !p.self ? p.otherId : p.tokenId;
      if (!on) continue;
      const list = out.get(on) ?? [];
      // A Page's VFX that plays on each hit plays from the clash animation instead (shared/vfxStudio.ts stepPlays).
      if (v.def.perHit && p.defId.startsWith("map:") && !p.self) continue;
      if (list.length < MAX_VFX_PER_TOKEN && !list.some((x) => x.id === v.id)) list.push({ id: v.id, def: p.hue ? recolorVfx(v.def, p.hue) : v.def, stacks: 1, ...(on !== p.tokenId ? { from: p.tokenId } : {}) });
      out.set(on, list);
    }
  }
  return out;
}

/** How strong a VFX looks at some stacks: 1 unless it grows with stacks, then from 0.4 at 1 stack to 1 at FULL_STACKS. */
export function stackStrength(def: VfxDef, stacks: number): number {
  if (!def.scaleWithStacks) return 1;
  const s = Math.min(FULL_STACKS, Math.max(1, Math.floor(stacks)));
  return Math.round((0.4 + (0.6 * (s - 1)) / (FULL_STACKS - 1)) * 100) / 100;
}

/** How many particles a layer shows at that strength (at least 1). */
export function particleCount(layer: VfxLayer, strength = 1): number {
  return Math.max(1, Math.min(MAX_PARTICLES, Math.round((layer.count ?? 8) * strength)));
}

/** A particle's place in its layer: the same every time it's drawn, so particles don't jump around on re-render. */
export interface ParticleSpot {
  /** Across the token, 0 to 1. */
  x: number;
  /** When it starts, as a share of one loop (0 to 1). */
  delay: number;
  /** Size, about 0.6 to 1.4 times the layer's. */
  scale: number;
  /** Sideways drift, -1 to 1. */
  drift: number;
  /** Direction for bursts and orbits, in degrees. */
  angle: number;
  /** Uses the layer's second color. */
  alt: boolean;
  /** Emitter life randomness: this particle's life, as a share of the layer's loop. Missing: tied to its size. */
  life?: number;
  /** Emitter spin: whole turns over its life. */
  spin?: number;
}

/** A small seeded random generator (mulberry32), so a layer's particles are always laid out the same. */
function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h << 13) | (h >>> 19);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Where each of a layer's particles goes. Spread evenly, with a little randomness so it looks natural.
 * A layer with no emitter settings is laid out exactly as it always was; the extra randomness the
 * emitter uses comes from a second seed, so it never moves the rest.
 */
export function particleSpots(layer: VfxLayer, n: number): ParticleSpot[] {
  const rand = seeded(layer.id);
  const more = seeded(`${layer.id}:emitter`);
  const e = layer.emitter ?? {};
  const custom = layer.flow === "custom";
  const width = e.width ?? (custom ? 0 : 1);
  const coned = layer.flow === "burst" && (e.cone !== undefined || e.dir !== undefined);
  const cone = e.cone ?? 360;
  return Array.from({ length: n }, (_, i) => {
    const r = [rand(), rand(), rand(), rand(), rand()];
    const extra = [more(), more()];
    const x = (i + 0.2 + r[0] * 0.6) / n;
    const sizeVar = e.sizeVar ?? DEFAULT_SIZE_VAR;
    // CSS turns 0deg to the right; the cone's direction counts from straight up.
    const angle = coned
      ? (e.dir ?? 0) - 90 + (cone >= 360 ? (360 * i) / n + r[4] * 20 : (n === 1 ? 0 : ((i + 0.5) / n - 0.5) * cone) + (r[4] - 0.5) * Math.min(20, cone / n))
      : (360 * i) / n + r[4] * 20;
    const spot: ParticleSpot = {
      x: Math.round((width === 1 ? x : 0.5 + (x - 0.5) * width) * 1000) / 1000,
      delay: Math.round(((i / n + r[1] * 0.3) % 1) * 1000) / 1000,
      scale: Math.round((e.sizeVar === undefined ? 0.6 + r[2] * 0.8 : Math.max(0.05, 1 + (r[2] * 2 - 1) * sizeVar)) * 100) / 100,
      drift: Math.round((r[3] * 2 - 1) * 100) / 100,
      angle: Math.round(angle),
      alt: !!layer.color2 && i % 2 === 1,
    };
    if (e.lifeVar !== undefined) spot.life = Math.round(Math.max(0.2, 1 + (extra[0] * 2 - 1) * e.lifeVar * 0.8) * 1000) / 1000;
    if (e.spin) spot.spin = Math.round(e.spin * (0.6 + extra[1] * 0.8) * 1000) / 1000;
    return spot;
  });
}

/** Slowest a layer moves when it moves at all: a speed of 0 holds it still instead (heldStill). */
const MIN_MOVING_SPEED = 0.05;

/** Seconds one loop of a layer takes at its speed. */
export function loopSeconds(layer: Pick<VfxLayer, "speed" | "type">): number {
  const base = layer.type === "particles" ? 2.4 : layer.type === "motion" ? 0.9 : 2;
  return Math.round((base / Math.max(MIN_MOVING_SPEED, layer.speed)) * 100) / 100;
}

/** A layer set to speed 0: drawn, but held still part-way through its loop. */
export const heldStill = (layer: Pick<VfxLayer, "speed">) => layer.speed <= 0;

/**
 * How a Motion layer's movement plays: seconds per loop and how many loops. With a duration it moves
 * for exactly that long: the loops that fit best (at least one), each stretched or squeezed a little
 * so they end on time (a 0.4 s shake is one quick shake, not a 0.9 s one). Without one it loops
 * "infinite"ly while a looping VFX is on, or enough to fill a one-time VFX.
 */
export function motionTiming(layer: Pick<VfxLayer, "speed" | "type" | "duration">, once: boolean): { seconds: number; repeats: number | "infinite" } {
  const loop = loopSeconds(layer);
  if (layer.duration) {
    const repeats = Math.max(1, Math.round(layer.duration / loop));
    return { seconds: Math.round((layer.duration / repeats) * 1000) / 1000, repeats };
  }
  return { seconds: loop, repeats: once ? Math.max(1, Math.round(GAIN_MS / 1000 / loop)) : "infinite" };
}

/** How many times a Motion layer's movement repeats (motionTiming). */
export const motionRepeats = (layer: Pick<VfxLayer, "speed" | "type" | "duration">, once: boolean): number | "infinite" => motionTiming(layer, once).repeats;

/** Seconds from a VFX's start until its Motion layer stops moving: its delay plus its duration. 0 when it has none or moves the whole time. */
export function motionEndSeconds(def: Pick<VfxDef, "layers">): number {
  const m = def.layers.find((l) => l.type === "motion");
  return m?.duration ? (m.delay ?? 0) + m.duration : 0;
}

/**
 * How long a one-time VFX plays before it's taken off, in ms: GAIN_MS, longer for slow layers, and
 * at least as long as its Motion layer is set to move.
 */
export function onceMs(def: Pick<VfxDef, "layers">): number {
  const slowest = Math.max(0.5, Math.min(1, ...def.layers.filter((l) => !heldStill(l)).map((l) => l.speed)));
  const motion = def.layers.find((l) => l.type === "motion")?.duration ?? 0;
  // A layer with timed curves plays them through to the end.
  const curves = Math.max(0, ...def.layers.filter((l) => l.type !== "particles").map((l) => (l.delay ?? 0) + (l.curves?.seconds ?? 0)));
  // A timed layer plays its part: from its delay, for its length (or the usual play time).
  const timed = Math.max(0, ...def.layers.map((l) => (l.delay ?? 0) + (l.type === "motion" ? (l.duration ?? 0) : (l.length ?? (l.delay ? GAIN_MS / 1000 : 0)))));
  const board = Math.max(0, ...def.layers.filter((l) => l.type === "strike").map((l) => (l.delay ?? 0) * 1000 + strikeMs(l)));
  return Math.max(Math.round(GAIN_MS / slowest), Math.round(motion * 1000), Math.round(curves * 1000), Math.round(timed * 1000), board);
}

/** The characters in a clash (or any Page resolving): the attacker and every target. "When a clash starts" VFX play on these. */
export function clashTokens(fx: Pick<ClashFx, "a" | "b" | "targets">): string[] {
  return [...new Set([fx.a, ...(fx.targets?.length ? fx.targets : [fx.b])].filter(Boolean))];
}
