// Board VFX: Travel and Strike layers (shared/vfx.ts, shapes in shared/boardFx.ts) drawn as SVG over
// the whole map, so a slash or an impact can be bigger than the token and a shot can fly from one
// character to another. They play once and are gone; nothing is saved or sent.
import { useEffect, useRef, useState } from "react";
import { heading, strikePaths, strikeRadius, TILE, tilesBetween, tokenCenter, travelPlays, travelPoints, type Point } from "../../../shared/boardFx.ts";
import type { EffectProc, Token } from "../../../shared/types.ts";
import { isBoardLayer, strikeMs, travelMs, travelTotalMs, type VfxDef, type VfxLayer } from "../../../shared/vfx.ts";
import type { Burst, VfxByStatus } from "./VfxView.tsx";
import { AreaFill, Afterimage, CurveG, curveMs, DecalIn, Rain, studioLayerMs, TextPop } from "./BoardLayers.tsx";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface BoardPlay {
  key: string;
  def: VfxDef;
  /** Travel layers start here; none: they don't play. */
  from?: Point;
  /** Where Strike layers play, and Travel layers land. */
  to: Point;
}

/** How long one map layer plays after its delay, in ms. */
function layerMs(l: VfxLayer, tiles: number, stop: number, travels: boolean): number {
  return l.type === "strike" ? strikeMs(l) + stop : l.type === "travel" && travels ? travelTotalMs(l, tiles) : studioLayerMs(l) + (l.type === "text" ? stop : 0);
}

/** How long a play lasts, so it can be taken off once it's done. */
export function boardPlayMs(p: BoardPlay): number {
  const tiles = p.from ? tilesBetween(p.from, p.to) : 0;
  const stop = p.def.screen?.hitStop ?? 0;
  return Math.max(
    0,
    ...p.def.layers.map((l) => (l.delay ?? 0) * 1000 + Math.max(curveMs(l) + (l.type === "strike" || l.type === "text" ? stop : 0), layerMs(l, tiles, stop, !!p.from))),
  );
}

/**
 * What to draw: Strike layers of every one-time VFX playing on a token (bursts from useVfxBursts), and
 * Travel layers of Pages and Dice effects that went off since this screen opened, from user to target.
 */
export function useBoardPlays(tokens: Record<string, Token>, byStatus: VfxByStatus | undefined, procs: EffectProc[] | undefined, bursts: Record<string, Burst[]>): BoardPlay[] {
  const [plays, setPlays] = useState<BoardPlay[]>([]);
  const seenProc = useRef<number | null>(null);
  const seenBursts = useRef(new Set<number>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const add = (list: BoardPlay[]) => {
    if (!list.length) return;
    setPlays((p) => [...p, ...list]);
    for (const play of list) {
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        setPlays((p) => p.filter((x) => x.key !== play.key));
      }, boardPlayMs(play) + 150);
      timers.current.add(timer);
    }
  };
  useEffect(() => {
    const last = seenProc.current;
    seenProc.current = Math.max(last ?? 0, ...(procs ?? []).map((p) => p.id));
    if (last === null || !byStatus?.size) return;
    const list: BoardPlay[] = [];
    for (const t of travelPlays(procs, last, byStatus)) {
      const a = tokens[t.from];
      const b = tokens[t.to];
      if (a && b) list.push({ key: `t:${t.key}`, def: t.def, from: tokenCenter(a), to: tokenCenter(b) });
    }
    add(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [procs, byStatus]);
  useEffect(() => {
    const now = new Set<number>();
    const list: BoardPlay[] = [];
    for (const [id, bs] of Object.entries(bursts)) {
      for (const b of bs) {
        now.add(b.key);
        // Every board layer but Travel (which flies from the Page's user: travelPlays above) plays over the character.
        const layers = b.def.layers.filter((l) => isBoardLayer(l) && l.type !== "travel");
        if (seenBursts.current.has(b.key) || !layers.length) continue;
        const t = tokens[id];
        const from = b.from ? tokens[b.from] : undefined;
        if (t) list.push({ key: `s:${b.key}`, def: { ...b.def, layers }, to: tokenCenter(t), ...(from ? { from: tokenCenter(from) } : {}) });
      }
    }
    seenBursts.current = now;
    add(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bursts]);
  return plays;
}

/** Starts Web Animations on an element once it's drawn; cancelled when it goes. */
function useAnimate(ref: React.RefObject<Element | null>, make: (el: Element) => Animation[] | void, deps: unknown[]) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof (el as HTMLElement).animate !== "function") return;
    const anims = make(el) ?? [];
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

const fadeOnly = (el: Element, delay: number, ms: number) => [(el as HTMLElement).animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: ms, delay, fill: "both" })];

/** A burst where something lands: a ring and a starburst that grow and fade. */
function Impact({ at, layer, delay, still }: { at: Point; layer: VfxLayer; delay: number; still: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const ms = Math.round(strikeMs(layer) * 0.8);
  const r = 38 * Math.max(0.3, layer.size);
  useAnimate(
    ref,
    (el) =>
      still
        ? fadeOnly(el, delay, ms)
        : [
            (el as SVGGElement).animate(
              [
                { transform: "scale(0.2)", opacity: 1 },
                { transform: "scale(1.15)", opacity: 0 },
              ],
              // "forwards": until it lands it isn't there at all (a backwards fill would show it early).
              { duration: ms, delay, easing: "cubic-bezier(.2,.8,.3,1)", fill: "forwards" },
            ),
          ],
    [delay, ms, still],
  );
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <g ref={ref} style={{ opacity: 0 }}>
        <path d={strikePaths("impact", r)[0]} fill={layer.color2 ?? layer.color} opacity={0.55} />
        <circle r={r} fill="none" stroke={layer.color} strokeWidth={6 * layer.size} />
      </g>
    </g>
  );
}

function Travel({ layer, from, to, seed, still }: { layer: VfxLayer; from: Point; to: Point; seed: string; still: boolean }) {
  const path = layer.path ?? "bolt";
  const delay = (layer.delay ?? 0) * 1000;
  const tiles = tilesBetween(from, to);
  const ms = travelMs(layer, tiles);
  const pts = travelPoints(path, from, to, 18, seed);
  const mover = useRef<SVGGElement>(null);
  const line = useRef<SVGGElement>(null);
  const glow = layer.color2 ?? layer.color;
  const w = Math.max(1, layer.size);
  // A bolt, wave or lobbed shot flies along its points, turned the way it's going.
  useAnimate(
    mover,
    (el) => {
      if (still) return [];
      const frames = pts.map((p, i) => {
        const next = pts[Math.min(pts.length - 1, i + 1)];
        const prev = pts[Math.max(0, i - 1)];
        const deg = path === "lob" ? i * 40 : heading(prev, next === p ? p : next);
        return { transform: `translate(${p.x}px, ${p.y}px) rotate(${deg}deg)`, opacity: i === 0 ? 0 : i === pts.length - 1 ? 0 : 1 };
      });
      return [(el as SVGGElement).animate(frames, { duration: ms, delay, easing: path === "lob" ? "linear" : "cubic-bezier(.3,0,.8,.7)", fill: "both" })];
    },
    [seed, ms, delay, still],
  );
  // A beam or chain is drawn from the user to the target, flickers, and fades.
  useAnimate(
    line,
    (el) => {
      const total = strikeMs(layer);
      if (still) return fadeOnly(el, delay, total);
      const strokes = [...el.querySelectorAll("polyline")].map((p) =>
        (p as SVGPolylineElement).animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0, offset: 0.18 }, { strokeDashoffset: 0 }], { duration: total, delay, fill: "both" }),
      );
      const flicker = path === "chain" ? [0, 1, 0.35, 1, 0.5, 1, 0.2, 0] : [0, 1, 1, 0.8, 0];
      return [...strokes, (el as SVGGElement).animate(flicker.map((o) => ({ opacity: o })), { duration: total, delay, fill: "both" })];
    },
    [seed, delay, still],
  );
  const points = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  if (path === "beam" || path === "chain") {
    const core = path === "beam" ? 7 * w : 4 * w;
    return (
      <g ref={line} style={{ opacity: 0 }}>
        <polyline points={points} fill="none" stroke={glow} strokeWidth={core * 3} strokeLinecap="round" strokeLinejoin="round" opacity={0.45} pathLength={1} strokeDasharray="1 1" />
        <polyline points={points} fill="none" stroke={layer.color} strokeWidth={core} strokeLinecap="round" strokeLinejoin="round" opacity={layer.opacity} pathLength={1} strokeDasharray="1 1" />
        {layer.impact && <Impact at={to} layer={layer} delay={delay + 60} still={still} />}
      </g>
    );
  }
  const trail = (layer.trail ?? 1) * 22 * w;
  const head = 8 * w;
  return (
    <>
      <g ref={mover} style={still ? { opacity: 0 } : { opacity: 0, transformBox: "view-box", transformOrigin: "0 0" }}>
        {path === "wave" ? (
          <>
            <path d={`M ${-head} ${-head * 4} Q ${head * 2.4} 0 ${-head} ${head * 4}`} fill="none" stroke={glow} strokeWidth={head * 1.6} strokeLinecap="round" opacity={0.45} />
            <path d={`M ${-head} ${-head * 4} Q ${head * 2.4} 0 ${-head} ${head * 4}`} fill="none" stroke={layer.color} strokeWidth={head * 0.6} strokeLinecap="round" opacity={layer.opacity} />
          </>
        ) : (
          <>
            {path !== "lob" && <line x1={-trail} y1={0} x2={0} y2={0} stroke={glow} strokeWidth={head * 1.2} strokeLinecap="round" opacity={0.5} />}
            <circle r={head * 1.7} fill={glow} opacity={0.35} />
            {path === "lob" ? <rect x={-head} y={-head * 0.35} width={head * 2} height={head * 0.7} rx={head * 0.2} fill={layer.color} opacity={layer.opacity} /> : <circle r={head} fill={layer.color} opacity={layer.opacity} />}
          </>
        )}
      </g>
      {layer.impact && <Impact at={to} layer={layer} delay={delay + (still ? 0 : ms)} still={still} />}
    </>
  );
}

function Strike({ layer, at, from, still, hitStop = 0 }: { layer: VfxLayer; at: Point; from?: Point; still: boolean; hitStop?: number }) {
  const style = layer.strike ?? "slash";
  const r = strikeRadius(layer);
  const ms = strikeMs(layer);
  const delay = (layer.delay ?? 0) * 1000 + hitStop;
  const ref = useRef<SVGGElement>(null);
  const glow = layer.color2 ?? layer.color;
  const w = Math.max(2, 7 * layer.size);
  useAnimate(
    ref,
    (el) => {
      if (still) return fadeOnly(el, delay, ms);
      const g = el as SVGGElement;
      if (style === "impact" || style === "shockwave") {
        return [
          g.animate(
            [
              { transform: "scale(0.15)", opacity: 0 },
              { transform: "scale(0.6)", opacity: 1, offset: 0.12 },
              { transform: style === "impact" ? "scale(1.1)" : "scale(1)", opacity: 0 },
            ],
            { duration: ms, delay, easing: "cubic-bezier(.15,.85,.35,1)", fill: "both" },
          ),
        ];
      }
      if (style === "pillar") {
        return [
          g.animate(
            [
              { transform: "scaleX(0)", opacity: 0 },
              { transform: "scaleX(1.25)", opacity: 1, offset: 0.25 },
              { transform: "scaleX(0.8)", opacity: 0.9, offset: 0.6 },
              { transform: "scaleX(0)", opacity: 0 },
            ],
            { duration: ms, delay, fill: "both" },
          ),
        ];
      }
      // Cuts: each stroke draws on fast, one after another, then the whole thing fades.
      const cuts = [...g.querySelectorAll("path")];
      const per = (i: number) => delay + Math.floor(i / 2) * ms * 0.22;
      return [
        ...cuts.map((p, i) => (p as SVGPathElement).animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: ms * 0.28, delay: per(i), easing: "cubic-bezier(.3,0,.2,1)", fill: "both" })),
        g.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: ms, delay, fill: "both" }),
      ];
    },
    [style, ms, delay, still, r],
  );
  // "Follow the swing": the cut runs along the line from the attacker, when there is one.
  const angle = style === "slash" || style === "cross" || style === "claw" ? (layer.follow && from ? heading(from, at) + 90 : (layer.angle ?? -25)) : 0;
  const paths = strikePaths(style, r);
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(${angle})`}>
      <g ref={ref} style={{ opacity: 0 }}>
        {style === "impact" ? (
          <>
            <path d={paths[0]} fill={glow} opacity={0.85} />
            <path d={paths[0]} fill="none" stroke={layer.color} strokeWidth={w * 0.6} strokeLinejoin="round" opacity={layer.opacity} transform="scale(0.7)" />
            <circle r={r * 0.3} fill={layer.color} opacity={layer.opacity} />
          </>
        ) : style === "shockwave" ? (
          <>
            <path d={paths[0]} fill="none" stroke={glow} strokeWidth={w * 2.2} opacity={0.4} />
            <path d={paths[0]} fill="none" stroke={layer.color} strokeWidth={w * 0.7} opacity={layer.opacity} />
          </>
        ) : style === "pillar" ? (
          <>
            <rect x={-r * 0.32} y={-r * 2.2} width={r * 0.64} height={r * 2.5} fill={glow} opacity={0.45} rx={r * 0.2} />
            <rect x={-r * 0.12} y={-r * 2.2} width={r * 0.24} height={r * 2.5} fill={layer.color} opacity={layer.opacity} rx={r * 0.1} />
            <ellipse cx={0} cy={r * 0.3} rx={r * 0.7} ry={r * 0.22} fill={glow} opacity={0.5} />
          </>
        ) : (
          paths.flatMap((d, i) => [
            <path key={`g${i}`} d={d} fill="none" stroke={glow} strokeWidth={w * 2.6} strokeLinecap="round" opacity={0.45} pathLength={1} strokeDasharray="1 1" />,
            <path key={`c${i}`} d={d} fill="none" stroke={layer.color} strokeWidth={w} strokeLinecap="round" opacity={layer.opacity} pathLength={1} strokeDasharray="1 1" />,
          ])
        )}
      </g>
    </g>
  );
}

/** Every board VFX playing now, over a map `width` by `height` tiles. */
/**
 * Every board VFX playing now, over a map `width` by `height` tiles. Marks show only with `decals`
 * (the Studio's preview): on the map they stay on their own layer (MarkLayer) for their rounds.
 */
export function BoardFx({ plays, width, height, still = reducedMotion(), decals = false }: { plays: BoardPlay[]; width: number; height: number; still?: boolean; decals?: boolean }) {
  if (!plays.length) return null;
  return (
    <svg className="map-layer board-fx" viewBox={`0 0 ${width * TILE} ${height * TILE}`} aria-hidden="true">
      {plays.map((p) => {
        const stop = still ? 0 : (p.def.screen?.hitStop ?? 0);
        const seed = (l: VfxLayer) => p.key + l.id;
        const tiles = p.from ? tilesBetween(p.from, p.to) : 0;
        return (
          <g key={p.key}>
            {/* Marks and areas under the rest. Each layer's own curves wrap it (CurveG); Rain's play on each drop. */}
            {p.def.layers.map((l) =>
              (l.type === "decal" && decals) || l.type === "area" ? (
                <CurveG key={l.id} layer={l} ms={layerMs(l, tiles, stop, !!p.from)} delay={(l.delay ?? 0) * 1000} still={still} seed={seed(l)}>
                  {l.type === "decal" ? <DecalIn layer={l} at={p.to} still={still} seed={seed(l)} /> : <AreaFill layer={l} at={p.to} still={still} seed={seed(l)} />}
                </CurveG>
              ) : null,
            )}
            {p.def.layers.map((l) => {
              const el =
                l.type === "strike" ? (
                  <Strike layer={l} at={p.to} from={p.from} still={still} hitStop={stop} />
                ) : l.type === "travel" && p.from ? (
                  <Travel layer={l} from={p.from} to={p.to} seed={seed(l)} still={still} />
                ) : l.type === "text" ? (
                  <TextPop layer={l} at={p.to} still={still} delay={stop} />
                ) : l.type === "rain" ? (
                  <Rain layer={l} at={p.to} still={still} seed={seed(l)} />
                ) : l.type === "afterimage" ? (
                  <Afterimage layer={l} at={p.to} from={p.from} still={still} />
                ) : null;
              if (!el) return null;
              if (l.type === "rain") return <g key={l.id}>{el}</g>;
              const wait = (l.delay ?? 0) * 1000 + (l.type === "strike" || l.type === "text" ? stop : 0);
              return (
                <CurveG key={l.id} layer={l} ms={layerMs(l, tiles, stop, !!p.from)} delay={wait} still={still} seed={seed(l)}>
                  {el}
                </CurveG>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
