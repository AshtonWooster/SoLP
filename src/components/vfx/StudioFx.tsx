// The VFX Studio at the table (shared/vfxStudio.ts): each die's look as the clash animation shows it
// landing, outcome looks, hit-stop, VFX sounds, E.G.O. cinematics, Marks that stay a few rounds and
// weather over a whole map. Everything here is worked out on each screen from what it already has;
// nothing is saved or sent.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { TILE, tokenCenter } from "../../../shared/boardFx.ts";
import type { ClashFx, GameDoc, MapInfo, TableState } from "../../../shared/types.ts";
import { curveFrames, DEFAULT_CURVE_SECONDS, hasCurves, MAX_DECALS, type VfxDef, type VfxLayer } from "../../../shared/vfx.ts";
import { cinematicFor, stepPlays, type VfxOutcomes } from "../../../shared/vfxStudio.ts";
import { linkKind } from "../../../shared/sound.ts";
import type { FxStep } from "./../clashSteps.ts";
import { gainMs, type Burst, type VfxByStatus } from "./VfxView.tsx";
import { MarkShape } from "./BoardLayers.tsx";
import { motionOff } from "../../prefs.ts";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Options for the Studio's VFX on one screen, from the game's settings. */
export interface StudioOptions {
  outcomes?: VfxOutcomes;
  /** Game setting "E.G.O. cinematics". */
  cinematics?: boolean;
  /** Game setting "Marks on the map". */
  marks?: boolean;
  /** How loud VFX sounds play here (0 or missing: they don't). */
  sound?: number;
}

/** Every VFX in the game by id, from the map's VFX lookup (which files each under "map:<id>"). */
export function useVfxById(byStatus: VfxByStatus | undefined): Record<string, VfxDef> {
  return useMemo(() => {
    const out: Record<string, VfxDef> = {};
    for (const [k, list] of byStatus ?? []) if (k.startsWith("map:") && list[0]) out[k.slice(4)] = list[0].def;
    return out;
  }, [byStatus]);
}

/** The bursts to play as each step of the clash animation shows its result (per-hit Attack sets and outcome looks). */
export function useStepBursts(step: FxStep | null | undefined, table: TableState, library: Record<string, VfxDef>, outcomes?: VfxOutcomes): Record<string, Burst[]> {
  const [bursts, setBursts] = useState<Record<string, Burst[]>>({});
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const seen = useRef("");
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const key = step && step.stage === "result" ? `${step.fx.id}:${step.round}` : "";
  useEffect(() => {
    if (!step || !key || key === seen.current) return;
    seen.current = key;
    const plays = stepPlays(step.fx, step.round, table.combat?.pages, library, outcomes);
    if (!plays.length) return;
    const started: Record<string, Burst[]> = {};
    for (const p of plays) {
      if (!table.tokens[p.on]) continue;
      (started[p.on] ??= []).push({ id: p.key, def: p.def, stacks: 1, key: Date.now() + Math.random(), ...(p.from ? { from: p.from } : {}) });
    }
    setBursts((b) => {
      const next = { ...b };
      for (const [id, list] of Object.entries(started)) next[id] = [...(next[id] ?? []), ...list];
      return next;
    });
    for (const [id, list] of Object.entries(started)) {
      for (const v of list) {
        const t = setTimeout(() => {
          timers.current.delete(t);
          setBursts((b) => ({ ...b, [id]: (b[id] ?? []).filter((x) => x.key !== v.key) }));
        }, gainMs(v.def));
        timers.current.add(t);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return bursts;
}

/** Two sets of bursts as one. */
export function mergeBursts(a: Record<string, Burst[]>, b: Record<string, Burst[]>): Record<string, Burst[]> {
  if (!Object.keys(b).length) return a;
  const out = { ...a };
  for (const [id, list] of Object.entries(b)) out[id] = [...(out[id] ?? []), ...list];
  return out;
}

/** Hit-stop: the map holds still for a moment as a big hit starts (its Strikes wait for it). */
export function useHitStop(ref: RefObject<HTMLElement | null>, bursts: Record<string, Burst[]>, still?: boolean) {
  const seen = useRef(new Set<number>());
  useEffect(() => {
    const now = new Set<number>();
    let stop = 0;
    for (const list of Object.values(bursts)) {
      for (const b of list) {
        now.add(b.key);
        if (!seen.current.has(b.key)) stop = Math.max(stop, b.def.screen?.hitStop ?? 0);
      }
    }
    seen.current = now;
    const el = ref.current;
    if (!stop || still || !el) return;
    el.classList.add("vfx-hitstop");
    const t = setTimeout(() => el.classList.remove("vfx-hitstop"), stop);
    return () => {
      clearTimeout(t);
      el.classList.remove("vfx-hitstop");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bursts]);
}

/** Sound layers: each plays its link once as its VFX starts (after its delay), at this screen's volume. */
export function useVfxSounds(bursts: Record<string, Burst[]>, volume = 0) {
  const seen = useRef(new Set<number>());
  useEffect(() => {
    const now = new Set<number>();
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const list of Object.values(bursts)) {
      for (const b of list) {
        now.add(b.key);
        if (seen.current.has(b.key) || volume <= 0) continue;
        for (const l of b.def.layers) {
          if (l.type !== "sound" || !l.sound || linkKind(l.sound) !== "file") continue;
          timers.push(
            setTimeout(() => {
              try {
                const a = new Audio(l.sound);
                a.volume = Math.max(0, Math.min(1, volume * l.opacity));
                void a.play().catch(() => undefined);
              } catch {
                // No audio here: the VFX plays without it.
              }
            }, (l.delay ?? 0) * 1000),
          );
        }
      }
    }
    seen.current = now;
    // Sounds are fire-and-forget: timers left from an earlier render still play.
    void timers;
  }, [bursts, volume]);
}

/** How long an E.G.O. resolution's cinematic holds its clash animation back, in ms (0: none). */
export function cinematicMs(fx: ClashFx, table: TableState | undefined, library: Record<string, VfxDef>, on: boolean): number {
  if (!on || !table?.combat) return 0;
  const page = fx.egoA ? table.combat.pages[fx.idA ?? ""] : fx.egoB ? table.combat.pages[fx.idB ?? ""] : undefined;
  const c = cinematicFor(page, library);
  return c ? Math.round(c.def.cinematic!.seconds * 1000) : 0;
}

/**
 * The E.G.O. cinematic over the whole map as an E.G.O. Page's resolution starts: the map dims, a
 * band sweeps in with the character's portrait, the Page's name and a line, then it all clears.
 * People who ask for less motion see the title card only, with no sweep.
 */
export function CinematicOverlay({ step, table, library, on }: { step: FxStep | null | undefined; table: TableState; library: Record<string, VfxDef>; on: boolean }) {
  const [playing, setPlaying] = useState<{ key: number; def: VfxDef; name: string; who: string; portrait?: string } | null>(null);
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!on || !step || step.stage !== "intro" || seen.current === step.fx.id) return;
    seen.current = step.fx.id;
    const fx = step.fx;
    const side = fx.egoA ? "a" : fx.egoB ? "b" : null;
    if (!side) return;
    const page = table.combat?.pages[(side === "a" ? fx.idA : fx.idB) ?? ""];
    const c = cinematicFor(page, library);
    if (!c) return;
    const tok = table.tokens[side === "a" ? fx.a : fx.b];
    setPlaying({ key: fx.id, def: c.def, name: page?.name ?? "", who: tok?.name ?? "", portrait: tok?.portrait });
    const t = setTimeout(() => setPlaying(null), c.def.cinematic!.seconds * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.fx.id, step?.stage, on]);
  if (!playing) return null;
  return <Cinematic key={playing.key} def={playing.def} name={playing.name} who={playing.who} portrait={playing.portrait} still={motionOff()} />;
}

/** One cinematic, as it plays (also the Studio's E.G.O. preview). */
export function Cinematic({ def, name, who, portrait, still = reducedMotion() }: { def: VfxDef; name: string; who: string; portrait?: string; still?: boolean }) {
  const c = def.cinematic!;
  const ms = c.seconds * 1000;
  const image = c.image ?? portrait;
  const style = {
    "--cin-ms": `${ms}ms`,
    "--cin-tilt": `${c.tilt}deg`,
    "--cin-a": c.colors[0],
    "--cin-b": c.colors[1],
    "--cin-edge": c.colors[2],
    "--cin-dim": c.dim,
  } as CSSProperties;
  return (
    <div className={`vfx-cinematic from-${c.from}${still ? " still" : ""}${c.font ? ` font-${c.font}` : ""}`} style={style} aria-live="polite">
      <div className="vfx-cinematic-dim" />
      <div className="vfx-cinematic-band">
        {c.lines && <div className="vfx-cinematic-lines" aria-hidden="true" />}
        {image && !still && <div className="vfx-cinematic-portrait" style={{ backgroundImage: `url("${image}")` }} aria-hidden="true" />}
      </div>
      <div className="vfx-cinematic-words">
        <strong className="vfx-cinematic-title">{c.title || name || "E.G.O."}</strong>
        <span className="vfx-cinematic-line">
          E.G.O.{who ? ` · ${who}` : ""}
          {c.line ? ` · “${c.line}”` : ""}
        </span>
      </div>
    </div>
  );
}

interface Mark {
  key: string;
  layer: VfxLayer;
  x: number;
  y: number;
  /** The round it was made in (0 outside combat), and the rounds it stays (missing: until combat ends). */
  round: number;
  rounds?: number;
}

/**
 * Marks (Mark layers) left on the map by VFX that played on this screen, under the tokens: each
 * fades a little each round and is gone after its rounds, when combat ends or the map changes. At
 * most MAX_DECALS; the oldest goes first. Only with the Game setting "Marks on the map".
 */
export function MarkLayer({ bursts, table, on }: { bursts: Record<string, Burst[]>; table: TableState; on: boolean }) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const seen = useRef(new Set<number>());
  const round = table.combat?.round ?? 0;
  const inCombat = !!table.combat;
  const mapId = table.map.id ?? "";
  useEffect(() => {
    const now = new Set<number>();
    const add: Mark[] = [];
    for (const [id, list] of Object.entries(bursts)) {
      for (const b of list) {
        now.add(b.key);
        if (seen.current.has(b.key) || !on) continue;
        const t = table.tokens[id];
        if (!t) continue;
        const at = tokenCenter(t);
        for (const l of b.def.layers) if (l.type === "decal") add.push({ key: `${b.key}:${l.id}`, layer: l, x: at.x, y: at.y, round, rounds: l.rounds });
      }
    }
    seen.current = now;
    if (add.length) setMarks((m) => [...m, ...add].slice(-MAX_DECALS));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bursts, on]);
  // Gone when combat ends or the map changes; expired ones go as rounds pass.
  useEffect(() => setMarks([]), [mapId, inCombat]);
  useEffect(() => setMarks((m) => m.filter((x) => !x.rounds || round - x.round < x.rounds)), [round]);
  if (!on || !marks.length) return null;
  const { width, height } = table.map;
  return (
    <svg className="map-layer board-marks" viewBox={`0 0 ${width * TILE} ${height * TILE}`} aria-hidden="true">
      {marks.map((m) => {
        const age = round - m.round;
        const fade = m.rounds ? Math.max(0.25, 1 - age / m.rounds) : 1;
        return (
          <g key={m.key} transform={`translate(${m.x} ${m.y})`} opacity={fade * m.layer.opacity} className="board-mark">
            <MarkShape layer={m.layer} r={Math.max(0.3, m.layer.size) * TILE * 0.6} seed={m.key} />
          </g>
        );
      })}
    </svg>
  );
}

/** A map's weather: its VFX's Weather layers drawn over the whole map, under the tokens' names. */
export function WeatherLayer({ map, library }: { map: MapInfo; library: Record<string, VfxDef> }) {
  const def = map.weather ? library[map.weather] : undefined;
  const layers = def?.layers.filter((l) => l.type === "weather") ?? [];
  if (!layers.length) return null;
  return (
    <div className={"map-layer vfx-weather-layer" + (motionOff() ? " still" : "")} aria-hidden="true">
      {layers.map((l) => (
        <WeatherView key={l.id} layer={l} />
      ))}
    </div>
  );
}

/** One Weather layer filling the element it's in: drops, flakes, ash, embers or drifting fog. */
export function WeatherView({ layer }: { layer: VfxLayer }) {
  const n = Math.min(60, layer.count ?? 40);
  const kind = layer.weather ?? "rain";
  const dur = (kind === "rain" ? 0.8 : kind === "fog" ? 14 : 6) / Math.max(0.1, layer.speed || 1);
  const items = useMemo(() => {
    let h = 7;
    const rnd = () => ((h = (h * 16807) % 2147483647) / 2147483647);
    return Array.from({ length: kind === "fog" ? Math.min(6, n) : n }, () => ({ x: rnd() * 100, d: rnd(), s: 0.6 + rnd() * 0.8 }));
  }, [n, kind]);
  // Curves on weather loop over the whole map (a storm that swells and fades, fog that drifts).
  const ref = useRef<HTMLDivElement>(null);
  const curveSig = JSON.stringify(layer.curves);
  useEffect(() => {
    const el = ref.current;
    if (!el || !layer.curves || !hasCurves(layer) || typeof el.animate !== "function") return;
    const ms = (layer.curves.seconds ?? DEFAULT_CURVE_SECONDS) * 1000;
    const anim = el.animate(curveFrames(layer.curves) as unknown as Keyframe[], { duration: ms, iterations: Infinity });
    if (motionOff()) {
      anim.pause();
      anim.currentTime = ms / 2;
    }
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curveSig]);
  return (
    <div ref={ref} className={`vfx-weather ${kind}`} style={{ "--c": layer.color, "--op": layer.opacity, "--size": layer.size } as CSSProperties}>
      {items.map((p, i) => (
        <i key={i} style={{ left: `${p.x}%`, animationDuration: `${dur * (kind === "rain" ? 1 : p.s)}s`, animationDelay: `${-p.d * dur}s`, "--s": p.s } as CSSProperties} />
      ))}
    </div>
  );
}

/** The Studio's options for a screen from the game's settings; `sound` is how loud VFX sounds play there (0: not at all). */
export function studioOptions(game: GameDoc | undefined, sound = 0): StudioOptions {
  const s = game?.settings;
  return { outcomes: s?.vfxOutcomes, cinematics: s?.egoCinematics === true, marks: s?.mapMarks === true, sound };
}
