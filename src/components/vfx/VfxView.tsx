// Draws VFX (shared/vfx.ts) on a token: auras, particles, tints and icons as plain elements animated
// with CSS (vfx.css), and motion as a style for the token itself. Nothing here is saved or sent.
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  gainedStatuses,
  lostStatuses,
  newProcs,
  dieProcVfx,
  stacksByStatus,
  vfxPlaying,
  clashTokens,
  colorFrames,
  curveFrames,
  curveSeconds,
  FLASH_MS,
  DIM_MS,
  particleFrames,
  SHAKE_MS,
  hasCurves,
  heldStill,
  loopSeconds,
  motionTiming,
  onceMs,
  particleCount,
  particleLife,
  particleSpots,
  stackStrength,
  type TokenVfx,
  type VfxDef,
  type VfxLayer,
} from "../../../shared/vfx.ts";
import type { ClashFx, Effect, EffectProc, Token } from "../../../shared/types.ts";
import "./vfx.css";

export type VfxByStatus = Map<string, { id: string; def: VfxDef }[]>;

const vars = (v: Record<string, string | number>) => v as CSSProperties;

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Each particle's own life on top of its movement: its shape (the ::before, and a spark's trail, the
 * ::after) follows the layer's curves, gravity and spin over that particle's life, in step with the
 * particle's movement, and strays within each key's spread by its own amount. Its color follows the
 * layer's color over life. Held still (speed 0) or for people who ask for less motion, it holds where
 * the particle's movement holds. Browsers that can't animate a ::before show the particles without these.
 */
function useParticleLife(ref: RefObject<HTMLSpanElement | null>, layer: VfxLayer, n: number, once: boolean) {
  const sig = JSON.stringify([layer.curves, layer.colors, layer.emitter, layer.trail, layer.flow]) + layer.id + layer.speed + layer.shape + layer.size;
  useEffect(() => {
    const el = ref.current;
    const hasLife = hasCurves(layer) || !!layer.emitter?.gravity || !!layer.emitter?.spin;
    if (!el || (!hasLife && !layer.colors)) return;
    const spots = particleSpots(layer, n);
    const still = heldStill(layer) || reducedMotion();
    const anims: Animation[] = [];
    el.querySelectorAll(":scope > i").forEach((p, i) => {
      const spot = spots[i];
      if (!spot || typeof (p as HTMLElement).animate !== "function") return;
      const life = particleLife(layer, spot, once);
      const timing = (pseudoElement: string): KeyframeAnimationOptions => ({
        duration: life.seconds * 1000,
        delay: life.delay * 1000,
        iterations: once ? 1 : Infinity,
        fill: "both",
        pseudoElement,
      });
      const add = (frames: Keyframe[], pseudo: string) => {
        try {
          const anim = (p as HTMLElement).animate(frames, timing(pseudo));
          if (still) {
            anim.pause();
            // Where the particle's own (paused) movement sits.
            anim.currentTime = Math.max(0, -life.delay * 1000);
          }
          anims.push(anim);
        } catch {
          // No ::before animations here: the particles still show, without these.
        }
      };
      const pseudos = layer.trail ? ["::before", "::after"] : ["::before"];
      if (hasLife) {
        for (const pseudo of pseudos) {
          let baseFilter: string | undefined;
          try {
            baseFilter = getComputedStyle(p, pseudo).filter;
          } catch {
            baseFilter = undefined;
          }
          const frames = particleFrames(layer, i, spot, baseFilter);
          if (frames) add(frames as unknown as Keyframe[], pseudo);
        }
      }
      if (layer.colors) for (const pseudo of pseudos) add(colorFrames(layer.colors) as unknown as Keyframe[], pseudo);
    });
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, n, once]);
}

function Particles({ layer, strength, once, base }: { layer: VfxLayer; strength: number; once: boolean; base: CSSProperties }) {
  const n = particleCount(layer, strength);
  const ref = useRef<HTMLSpanElement>(null);
  useParticleLife(ref, layer, n, once);
  const trail = layer.shape === "spark" && layer.trail ? " trail" : "";
  return (
    <span ref={ref} className={`vfx-layer vfx-particles ${layer.flow ?? "rise"} ${layer.shape ?? "dot"}${trail}`} style={trail ? { ...base, ...vars({ "--trail": layer.trail! }) } : base}>
      {particleSpots(layer, n).map((p, i) => {
        const life = particleLife(layer, p, once);
        return (
          <i
            key={i}
            data-g={layer.shape === "glyph" ? layer.glyph : undefined}
            style={vars({
              "--x": `${p.x * 100}%`,
              "--s": p.scale,
              "--drift": p.drift,
              "--a": `${p.angle}deg`,
              // Looping particles start part-way through, so the effect is already full when it appears.
              animationDelay: `${life.delay}s`,
              // Set here as well as in vfx.css, so a particle with its own life length moves for that long.
              ...(p.life !== undefined ? { animationDuration: `${life.seconds}s` } : {}),
              ...(p.alt ? { "--c": layer.color2! } : {}),
            })}
          />
        );
      })}
    </span>
  );
}

/** A non-particle layer's color over time, over one pass of its curves (or its length, or the play time). */
function useLayerColors(ref: RefObject<HTMLSpanElement | null>, layer: VfxLayer, once: boolean, playMs: number) {
  const sig = JSON.stringify(layer.colors) + (layer.curves?.seconds ?? "") + (layer.length ?? "");
  useEffect(() => {
    const el = ref.current;
    if (!el || !layer.colors || typeof el.animate !== "function") return;
    const seconds = layer.curves?.seconds ?? (once ? (layer.length ?? playMs / 1000) : curveSeconds(layer, false, playMs));
    try {
      const anim = el.animate(colorFrames(layer.colors) as unknown as Keyframe[], { duration: seconds * 1000, iterations: once ? 1 : Infinity, fill: "both" });
      if (reducedMotion()) {
        anim.pause();
        anim.currentTime = (seconds * 1000) / 2;
      }
      return () => anim.cancel();
    } catch {
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, once, playMs]);
}

function Layer({ layer, strength, once, playMs }: { layer: VfxLayer; strength: number; once: boolean; playMs: number }) {
  const dur = loopSeconds(layer);
  const ref = useRef<HTMLSpanElement>(null);
  useLayerColors(ref, layer.type === "particles" ? { ...layer, colors: undefined } : layer, once, playMs);
  const base = vars({
    "--c": layer.color,
    "--vc": layer.colors?.[0]?.c ?? layer.color,
    "--c2": layer.color2 ?? layer.color,
    "--size": layer.size,
    "--op": Math.min(1, layer.opacity * (0.5 + strength / 2)),
    "--dur": `${dur}s`,
    "--amp": layer.size * strength,
    ...(layer.image ? { "--img": `url("${layer.image}")` } : {}),
    // Speed 0: everything in the layer holds still part-way through its loop.
    ...(heldStill(layer) ? { "--vfx-state": "paused" } : {}),
  });
  switch (layer.type) {
    case "aura":
      return layer.aura === "ripple" ? (
        <span ref={ref} className="vfx-layer vfx-aura ripple" style={base}>
          <i />
          <i style={{ animationDelay: once ? "0s" : `${-dur / 2}s` }} />
        </span>
      ) : (
        <span ref={ref} className={`vfx-layer vfx-aura ${layer.aura ?? "glow"}`} style={base} />
      );
    case "tint":
      return <span ref={ref} className={`vfx-layer vfx-tint ${layer.tint ?? "pulse"}`} style={base} />;
    case "icon":
      return (
        <span ref={ref} className={`vfx-layer vfx-icon ${layer.spot ?? "topRight"}`} style={base}>
          {layer.glyph}
        </span>
      );
    case "particles":
      return <Particles layer={layer} strength={strength} once={once} base={base} />;
    case "motion":
    // Board layers play on the map (BoardFx.tsx), not on the token; sounds aren't drawn; weather covers a whole map.
    case "travel":
    case "strike":
    case "text":
    case "area":
    case "rain":
    case "decal":
    case "afterimage":
    case "sound":
    case "weather":
      return null;
  }
}


/**
 * A layer with keyframe curves (the editor's Advanced mode): a wrapper the curves fade, grow, spin,
 * move and brighten with the Web Animations API, looping while the VFX is on or once for a one-time
 * VFX. People who ask for less motion see it held part-way through, like the rest of a VFX.
 */
function CurveTrack({ layer, once, playMs, children }: { layer: VfxLayer; once: boolean; playMs: number; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const sig = JSON.stringify(layer.curves);
  useEffect(() => {
    const el = ref.current;
    if (!el || !layer.curves || typeof el.animate !== "function") return;
    const anim = el.animate(curveFrames(layer.curves) as unknown as Keyframe[], {
      duration: curveSeconds(layer, once, playMs) * 1000,
      iterations: once ? 1 : Infinity,
      fill: "both",
    });
    if (reducedMotion()) {
      anim.pause();
      anim.currentTime = (curveSeconds(layer, once, playMs) * 1000) / 2;
    }
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, once, playMs]);
  return (
    <span ref={ref} className="vfx-track">
      {children}
    </span>
  );
}

/**
 * Layer timing: a layer with a delay shows only once that long has passed since the VFX started, and
 * one with a length goes away after showing that long. It starts fresh when it shows, so a one-time
 * burst plays from its beginning. People who ask for less motion see it straight away and keep it.
 */
function Timed({ layer, children }: { layer: VfxLayer; children: ReactNode }) {
  const delay = layer.delay ?? 0;
  const length = layer.type === "motion" ? 0 : (layer.length ?? 0);
  const [phase, setPhase] = useState<"wait" | "on" | "done">(delay > 0 ? "wait" : "on");
  useEffect(() => {
    if (reducedMotion()) return setPhase("on");
    setPhase(delay > 0 ? "wait" : "on");
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (delay > 0) timers.push(setTimeout(() => setPhase("on"), delay * 1000));
    if (length > 0) timers.push(setTimeout(() => setPhase("done"), (delay + length) * 1000));
    return () => timers.forEach(clearTimeout);
  }, [delay, length]);
  return phase === "on" ? <>{children}</> : null;
}

/** One VFX's look on a token (motion aside: see motionStyle). Fills the element it's in, which must be positioned. */
export function VfxView({ def, stacks, once = false }: { def: VfxDef; stacks: number; once?: boolean }) {
  const strength = stackStrength(def, stacks);
  const playMs = onceMs(def);
  return (
    <span className={"vfx" + (once ? " once" : "")} aria-hidden="true">
      {def.layers.map((l) => {
        // Particle curves play on each particle (useParticleLife); other layers' curves move the whole layer.
        const look =
          l.type !== "motion" && l.type !== "particles" && hasCurves(l) ? (
            <CurveTrack layer={l} once={once} playMs={playMs}>
              <Layer layer={l} strength={strength} once={once} playMs={playMs} />
            </CurveTrack>
          ) : (
            <Layer layer={l} strength={strength} once={once} playMs={playMs} />
          );
        return l.delay || l.length ? (
          <Timed key={`${l.id}:${l.delay ?? 0}:${l.length ?? 0}`} layer={l}>
            {look}
          </Timed>
        ) : (
          <Fragment key={l.id}>{look}</Fragment>
        );
      })}
    </span>
  );
}

/**
 * The token's own animation for the first Motion layer among its VFX, with the turn glow kept when
 * it's that character's turn. Nothing when there's no Motion layer.
 */
export function motionStyle(list: { def: VfxDef; stacks: number; once?: boolean }[], active = false): CSSProperties | undefined {
  for (const v of list) {
    const m = v.def.layers.find((l) => l.type === "motion");
    if (!m) continue;
    // Held still (speed 0) or no strength: the token doesn't move.
    if (heldStill(m) || m.size <= 0) return active ? vars({ animation: "pulse 1.4s ease-in-out infinite" }) : undefined;
    const { seconds, repeats } = motionTiming(m, !!v.once);
    // A delayed Motion layer waits, then moves (it holds still until then).
    const anim = `vfx-${m.motion ?? "shake"} ${seconds}s ease-in-out ${m.delay ? `${m.delay}s ` : ""}${repeats}`;
    return vars({
      "--amp": m.size * stackStrength(v.def, v.stacks),
      animation: active ? `pulse 1.4s ease-in-out infinite, ${anim}` : anim,
    });
  }
  return undefined;
}

/** How long a one-time VFX ("When gained" and the rest) plays before it's taken off. */
export const gainMs = (def: VfxDef) => onceMs(def);

export interface Burst extends TokenVfx {
  key: number;
}

/**
 * VFX that play once, playing right now, by token id: "When gained" ones when a character gains an
 * Effect (or more stacks of it), "When it goes off" ones when its rules fire, and "When it wears off"
 * ones when it comes off, and "When a clash starts" ones when a clash the character is in starts
 * playing (`clash`: the resolution playing now). Each stops after playing once. Characters appearing
 * (a new map, a device connecting) don't count as gaining their Effects, and Effects that went off
 * before this screen opened don't play.
 */
export function useVfxBursts(tokens: Record<string, Token>, byStatus: VfxByStatus | undefined, procs: EffectProc[] | undefined, clash?: ClashFx | null): Record<string, Burst[]> {
  const seen = useRef<Map<string, Effect[] | undefined> | null>(null);
  const seenProc = useRef<number | null>(null);
  const seenClash = useRef<number | null>(null);
  const [bursts, setBursts] = useState<Record<string, Burst[]>>({});
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const start = (started: Record<string, Burst[]>) => {
    if (Object.keys(started).length === 0) return;
    setBursts((b) => {
      const next = { ...b };
      for (const [id, list] of Object.entries(started)) next[id] = [...(next[id] ?? []).filter((x) => !list.some((y) => y.id === x.id)), ...list];
      return next;
    });
    for (const [id, list] of Object.entries(started)) {
      for (const v of list) {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          setBursts((b) => ({ ...b, [id]: (b[id] ?? []).filter((x) => x.key !== v.key) }));
        }, gainMs(v.def));
        timers.current.add(timer);
      }
    }
  };
  // A clash starting: once per resolution, as its animation begins.
  const clashId = clash?.id ?? null;
  useEffect(() => {
    if (!clash || clashId === null || clashId === seenClash.current) return;
    seenClash.current = clashId;
    if (!byStatus?.size) return;
    const started: Record<string, Burst[]> = {};
    for (const id of clashTokens(clash)) {
      const t = tokens[id];
      if (!t) continue;
      const stacks = stacksByStatus(t.effects);
      const list = vfxPlaying(stacks.keys(), byStatus, "clash", stacks);
      if (list.length) started[id] = list.map((v) => ({ ...v, key: Date.now() + Math.random() }));
    }
    start(started);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clashId, byStatus]);
  useEffect(() => {
    const before = seen.current;
    const lastProc = seenProc.current;
    seen.current = new Map(Object.values(tokens).map((t) => [t.id, t.effects]));
    seenProc.current = Math.max(lastProc ?? 0, ...(procs ?? []).map((p) => p.id));
    if (!before || !byStatus?.size) return;
    const fired = lastProc === null ? new Map<string, Set<string>>() : newProcs(procs, lastProc);
    const dice = lastProc === null ? new Map<string, TokenVfx[]>() : dieProcVfx(procs, lastProc, byStatus);
    const started: Record<string, Burst[]> = {};
    for (const t of Object.values(tokens)) {
      if (!before.has(t.id)) continue;
      const was = before.get(t.id);
      const stacks = new Map([...stacksByStatus(was), ...stacksByStatus(t.effects)]);
      const changed = was !== t.effects;
      const list = [
        ...(changed ? vfxPlaying(gainedStatuses(was, t.effects), byStatus, "gain", stacks) : []),
        ...vfxPlaying(fired.get(t.id) ?? [], byStatus, "proc", stacks),
        ...(dice.get(t.id) ?? []),
        ...(changed ? vfxPlaying(lostStatuses(was, t.effects), byStatus, "end", stacks) : []),
      ];
      if (list.length) started[t.id] = list.map((v) => ({ ...v, key: Date.now() + Math.random() }));
    }
    start(started);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens, byStatus, procs]);
  return bursts;
}

/**
 * A VFX's screen shake and flash (shared/vfx.ts ScreenFx) on an element: the map shakes, then settles;
 * a flash of color fades from it. Shaking is skipped for people who ask for less motion; a flash is
 * never fully solid and plays once, never as a strobe.
 */
export function playScreenFx(el: HTMLElement | null, screen: VfxDef["screen"], still = reducedMotion()) {
  if (!el || !screen || typeof el.animate !== "function") return;
  if (screen.shake && !still) {
    const px = screen.shake * 1.6;
    const steps = [1, -0.8, 0.6, -0.45, 0.3, -0.15, 0];
    el.animate(
      steps.map((k, i) => ({ translate: `${(k * px).toFixed(1)}px ${((i % 2 ? 0.5 : -0.5) * k * px).toFixed(1)}px` })),
      { duration: SHAKE_MS, easing: "ease-out", composite: "add" },
    );
  }
  if (screen.dim) {
    const dim = document.createElement("span");
    dim.className = "vfx-flash vfx-dim";
    dim.setAttribute("aria-hidden", "true");
    el.appendChild(dim);
    const anim = dim.animate([{ opacity: 0 }, { opacity: screen.dim, offset: 0.2 }, { opacity: screen.dim, offset: 0.7 }, { opacity: 0 }], { duration: DIM_MS, easing: "ease-in-out", fill: "forwards" });
    anim.onfinish = () => dim.remove();
    anim.oncancel = () => dim.remove();
  }
  if (screen.flash) {
    const flash = document.createElement("span");
    flash.className = "vfx-flash";
    flash.setAttribute("aria-hidden", "true");
    flash.style.background = screen.flash;
    el.appendChild(flash);
    const anim = flash.animate([{ opacity: screen.flashOpacity ?? 0.4 }, { opacity: 0 }], { duration: still ? FLASH_MS * 2 : FLASH_MS, easing: "ease-out", fill: "forwards" });
    anim.onfinish = () => flash.remove();
    anim.oncancel = () => flash.remove();
  }
}

/** Plays the screen shake and flash of each one-time VFX that starts playing on the map (bursts from useVfxBursts). */
export function useScreenFx(ref: RefObject<HTMLElement | null>, bursts: Record<string, Burst[]>, still?: boolean) {
  const seen = useRef(new Set<number>());
  useEffect(() => {
    const now = new Set<number>();
    const fresh: VfxDef["screen"][] = [];
    for (const list of Object.values(bursts)) {
      for (const b of list) {
        now.add(b.key);
        if (!seen.current.has(b.key) && b.def.screen) fresh.push(b.def.screen);
      }
    }
    seen.current = now;
    // Several at once: the strongest shake and the first flash, so they don't pile up.
    if (!fresh.length) return;
    const shake = Math.max(0, ...fresh.map((f) => f!.shake ?? 0));
    const flash = fresh.find((f) => f!.flash);
    const dim = Math.max(0, ...fresh.map((f) => f!.dim ?? 0));
    playScreenFx(ref.current, { ...(shake ? { shake } : {}), ...(dim ? { dim } : {}), ...(flash ? { flash: flash.flash, flashOpacity: flash.flashOpacity } : {}) }, still);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bursts]);
}
