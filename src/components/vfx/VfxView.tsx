// Draws VFX (shared/vfx.ts) on a token: auras, particles, tints and icons as plain elements animated
// with CSS (vfx.css), and motion as a style for the token itself. Nothing here is saved or sent.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  gainedStatuses,
  lostStatuses,
  newProcs,
  dieProcVfx,
  stacksByStatus,
  vfxPlaying,
  clashTokens,
  curveFrames,
  curveSeconds,
  hasCurves,
  heldStill,
  loopSeconds,
  motionRepeats,
  onceMs,
  particleCount,
  particleJitter,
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
 * Particle curves: each particle's shape (its ::before) follows the layer's curves over that
 * particle's own life, in step with the particle's movement, and strays within each key's spread by
 * its own amount. Held still (speed 0) or for people who ask for less motion, it holds where the
 * particle's movement holds. Browsers that can't animate a ::before show the particles without curves.
 */
function useParticleCurves(ref: RefObject<HTMLSpanElement | null>, layer: VfxLayer, n: number, once: boolean) {
  const sig = JSON.stringify(layer.curves) + layer.id + layer.speed + layer.shape + layer.size;
  useEffect(() => {
    const el = ref.current;
    if (!el || !layer.curves || !hasCurves(layer)) return;
    const spots = particleSpots(layer, n);
    const still = heldStill(layer) || reducedMotion();
    const anims: Animation[] = [];
    el.querySelectorAll(":scope > i").forEach((p, i) => {
      const spot = spots[i];
      if (!spot || typeof (p as HTMLElement).animate !== "function") return;
      const life = particleLife(layer, spot, once);
      try {
        const baseFilter = getComputedStyle(p, "::before").filter;
        const anim = (p as HTMLElement).animate(curveFrames(layer.curves!, { move: "cqmin", jitter: particleJitter(layer, i), baseFilter }) as unknown as Keyframe[], {
          duration: life.seconds * 1000,
          delay: life.delay * 1000,
          iterations: once ? 1 : Infinity,
          fill: "both",
          pseudoElement: "::before",
        });
        if (still) {
          anim.pause();
          // Where the particle's own (paused) movement sits.
          anim.currentTime = Math.max(0, -life.delay * 1000);
        }
        anims.push(anim);
      } catch {
        // No ::before animations here: the particles still show, without curves.
      }
    });
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, n, once]);
}

function Particles({ layer, strength, once, base }: { layer: VfxLayer; strength: number; once: boolean; base: CSSProperties }) {
  const n = particleCount(layer, strength);
  const ref = useRef<HTMLSpanElement>(null);
  useParticleCurves(ref, layer, n, once);
  return (
    <span ref={ref} className={`vfx-layer vfx-particles ${layer.flow ?? "rise"} ${layer.shape ?? "dot"}`} style={base}>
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
              ...(p.alt ? { "--c": layer.color2! } : {}),
            })}
          />
        );
      })}
    </span>
  );
}

function Layer({ layer, strength, once }: { layer: VfxLayer; strength: number; once: boolean }) {
  const dur = loopSeconds(layer);
  const base = vars({
    "--c": layer.color,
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
        <span className="vfx-layer vfx-aura ripple" style={base}>
          <i />
          <i style={{ animationDelay: once ? "0s" : `${-dur / 2}s` }} />
        </span>
      ) : (
        <span className={`vfx-layer vfx-aura ${layer.aura ?? "glow"}`} style={base} />
      );
    case "tint":
      return <span className={`vfx-layer vfx-tint ${layer.tint ?? "pulse"}`} style={base} />;
    case "icon":
      return (
        <span className={`vfx-layer vfx-icon ${layer.spot ?? "topRight"}`} style={base}>
          {layer.glyph}
        </span>
      );
    case "particles":
      return <Particles layer={layer} strength={strength} once={once} base={base} />;
    case "motion":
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

/** One VFX's look on a token (motion aside: see motionStyle). Fills the element it's in, which must be positioned. */
export function VfxView({ def, stacks, once = false }: { def: VfxDef; stacks: number; once?: boolean }) {
  const strength = stackStrength(def, stacks);
  const playMs = onceMs(def);
  return (
    <span className={"vfx" + (once ? " once" : "")} aria-hidden="true">
      {def.layers.map((l) =>
        // Particle curves play on each particle (useParticleCurves); other layers' curves move the whole layer.
        l.type !== "motion" && l.type !== "particles" && hasCurves(l) ? (
          <CurveTrack key={l.id} layer={l} once={once} playMs={playMs}>
            <Layer layer={l} strength={strength} once={once} />
          </CurveTrack>
        ) : (
          <Layer key={l.id} layer={l} strength={strength} once={once} />
        ),
      )}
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
    const dur = loopSeconds(m);
    const anim = `vfx-${m.motion ?? "shake"} ${dur}s ease-in-out ${motionRepeats(m, !!v.once)}`;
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
