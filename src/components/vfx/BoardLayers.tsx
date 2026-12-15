// The VFX Studio's board layers (shared/vfx.ts): Text, Area, Rain, Afterimage and Mark, drawn as
// SVG over the map in map units (shared/boardFx.ts TILE), animated with the Web Animations API so
// the Studio's preview can pause and scrub them. They play once and are gone; nothing is saved.
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { heading, TILE, type Point } from "../../../shared/boardFx.ts";
import { curveFrames, curveJitter, hasCurves, hasSpread, particleJitter, type VfxLayer } from "../../../shared/vfx.ts";

/** Starts Web Animations on an element once it's drawn; cancelled when it goes. */
function useAnimate(ref: RefObject<Element | null>, make: (el: HTMLElement) => Animation[] | void, deps: unknown[]) {
  useEffect(() => {
    const el = ref.current as HTMLElement | null;
    if (!el || typeof el.animate !== "function") return;
    const anims = make(el) ?? [];
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** A small seeded random (0 to 1), so a layer looks the same on every screen. */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const sp = (l: VfxLayer) => Math.max(0.25, l.speed || 1);
/** How long a Text layer shows, in ms. */
export const textMs = (l: VfxLayer) => Math.round((1100 + (l.length ?? 0) * 1000) / sp(l));
/** How long an Area layer shows, in ms (its length, or 1.5 s). */
export const areaMs = (l: VfxLayer) => Math.round(((l.length ?? 1.5) * 1000 + 500) / sp(l));
/** How long Rain falls, in ms. */
export const rainMs = (l: VfxLayer) => Math.round((1200 + (l.length ?? 0) * 1000) / sp(l));
export const afterimageMs = (l: VfxLayer) => Math.round(900 / sp(l));
/** A Mark's appearing (it then stays, on the map's mark layer, for its rounds). */
export const decalMs = (l: VfxLayer) => Math.round(1400 / sp(l));

/** How long a board layer from the Studio plays, in ms, after its delay. 0 for other layers. */
export function studioLayerMs(l: VfxLayer): number {
  switch (l.type) {
    case "text":
      return textMs(l);
    case "area":
      return areaMs(l);
    case "rain":
      return rainMs(l);
    case "afterimage":
      return afterimageMs(l);
    case "decal":
      return decalMs(l);
    default:
      return 0;
  }
}

/**
 * Keyframe curves on a map layer (the inspector's Curves): fade, grow, spin, move and brighten the
 * whole layer over one pass (its curves' length, or as long as the layer plays), from its start.
 * Moves are shares of the layer's own size. People who ask for less motion see it held part-way.
 */
export function CurveG({ layer, ms, delay = 0, still, seed, children }: { layer: VfxLayer; ms: number; delay?: number; still: boolean; seed?: string; children: ReactNode }) {
  const ref = useRef<SVGGElement>(null);
  const on = hasCurves(layer);
  const duration = Math.max(50, layer.curves?.seconds ? layer.curves.seconds * 1000 : ms);
  useAnimate(
    ref,
    (el) => {
      if (!on) return;
      // Variance: this play's own amount, the same on every screen (seeded by the play).
      const anim = el.animate(curveFrames(layer.curves!, hasSpread(layer.curves) ? { jitter: curveJitter(seed) } : {}) as unknown as Keyframe[], { duration, delay, fill: "both" });
      if (still) {
        anim.pause();
        anim.currentTime = delay + duration / 2;
      }
      return [anim];
    },
    [JSON.stringify(layer.curves), duration, delay, still, seed],
  );
  if (!on) return <>{children}</>;
  return (
    <g ref={ref} className="board-fx-curves" style={{ transformBox: "fill-box", transformOrigin: "center" }}>
      {children}
    </g>
  );
}

/** How long one pass of a map layer's curves lasts past its start, in ms (0 with no curves). */
export const curveMs = (l: VfxLayer) => (hasCurves(l) && l.curves?.seconds ? l.curves.seconds * 1000 : 0);

const fadeOnly = (el: HTMLElement, delay: number, ms: number) => [el.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: ms, delay, fill: "both" })];

/** A word stamped on the map over the character: it slams in big, holds, and fades. */
export function TextPop({ layer, at, still, delay: extra = 0 }: { layer: VfxLayer; at: Point; still: boolean; delay?: number }) {
  const ref = useRef<SVGGElement>(null);
  const ms = textMs(layer);
  const delay = (layer.delay ?? 0) * 1000 + extra;
  useAnimate(
    ref,
    (el) =>
      still
        ? fadeOnly(el, delay, ms)
        : [
            el.animate(
              [
                { transform: "scale(2.4) rotate(-10deg)", opacity: 0 },
                { transform: "scale(0.92) rotate(-6deg)", opacity: 1, offset: 0.14 },
                { transform: "scale(1) rotate(-6deg)", opacity: 1, offset: 0.22 },
                { transform: "scale(1.04) rotate(-6deg)", opacity: 1, offset: 0.75 },
                { transform: "scale(1.1) rotate(-6deg)", opacity: 0 },
              ],
              { duration: ms, delay, easing: "cubic-bezier(.2,.8,.3,1)", fill: "both" },
            ),
          ],
    [ms, delay, still],
  );
  const size = 34 * Math.max(0.3, layer.size);
  const glow = layer.color2 ?? layer.color;
  return (
    <g transform={`translate(${at.x} ${at.y - TILE * 0.9})`}>
      <g ref={ref} style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }}>
        <text textAnchor="middle" dominantBaseline="middle" className="board-fx-text" fontSize={size} fill={glow} stroke={glow} strokeWidth={size * 0.28} strokeLinejoin="round" opacity={0.55}>
          {layer.text}
        </text>
        <text textAnchor="middle" dominantBaseline="middle" className="board-fx-text" fontSize={size} fill={layer.color} opacity={layer.opacity}>
          {layer.text}
        </text>
      </g>
    </g>
  );
}

/** Tiles filled around the target: a glow that swells in, flickers while it lasts, and fades. */
export function AreaFill({ layer, at, still, seed, delay: extra = 0 }: { layer: VfxLayer; at: Point; still: boolean; seed: string; delay?: number }) {
  const ref = useRef<SVGGElement>(null);
  const ms = areaMs(layer);
  const delay = (layer.delay ?? 0) * 1000 + extra;
  useAnimate(
    ref,
    (el) => {
      if (still) return fadeOnly(el, delay, ms);
      const anims = [
        el.animate(
          [
            { transform: "scale(0.4)", opacity: 0 },
            { transform: "scale(1)", opacity: 1, offset: 0.12 },
            { transform: "scale(1)", opacity: 0.85, offset: 0.3 },
            { transform: "scale(1.02)", opacity: 1, offset: 0.55 },
            { transform: "scale(1)", opacity: 0.9, offset: 0.82 },
            { transform: "scale(1)", opacity: 0 },
          ],
          { duration: ms, delay, fill: "both" },
        ),
      ];
      el.querySelectorAll(".board-fx-lick").forEach((p, i) =>
        anims.push(
          (p as HTMLElement).animate([{ transform: "translateY(0) scaleY(0.6)", opacity: 0 }, { transform: "translateY(-14px) scaleY(1.2)", opacity: 1, offset: 0.4 }, { transform: "translateY(-30px) scaleY(0.4)", opacity: 0 }], {
            duration: 700 / sp(layer),
            delay: delay + i * 90,
            iterations: Math.max(1, Math.floor(ms / (700 / sp(layer)))),
          }),
        ),
      );
      return anims;
    },
    [ms, delay, still],
  );
  const r = Math.max(0.3, layer.size) * TILE;
  const glow = layer.color2 ?? "#ffffff";
  const id = `area-${seed.replace(/[^a-z0-9]/gi, "")}`;
  const rand = seeded(seed);
  const licks = Array.from({ length: Math.min(14, Math.round(4 + layer.size * 3)) }, () => {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * r * 0.8;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d };
  });
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <defs>
        <radialGradient id={id}>
          <stop offset="0%" stopColor={glow} stopOpacity={0.9} />
          <stop offset="45%" stopColor={layer.color} stopOpacity={0.75} />
          <stop offset="100%" stopColor={layer.color} stopOpacity={0} />
        </radialGradient>
      </defs>
      <g ref={ref} style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }} opacity={layer.opacity}>
        {layer.area === "square" ? (
          <rect x={-r} y={-r} width={r * 2} height={r * 2} fill={`url(#${id})`} stroke={layer.color} strokeOpacity={0.5} strokeDasharray="10 8" strokeWidth={3} />
        ) : (
          <circle r={r} fill={`url(#${id})`} />
        )}
        {licks.map((p, i) => (
          <ellipse key={i} className="board-fx-lick" cx={p.x} cy={p.y} rx={10 + layer.size * 2} ry={18 + layer.size * 3} fill={glow} opacity={0} style={{ transformBox: "fill-box", transformOrigin: "50% 100%" }} />
        ))}
      </g>
    </g>
  );
}

/** Streaks falling over an area around the target, each with a little puff where it lands. */
export function Rain({ layer, at, still, seed, delay: extra = 0 }: { layer: VfxLayer; at: Point; still: boolean; seed: string; delay?: number }) {
  const ref = useRef<SVGGElement>(null);
  const ms = rainMs(layer);
  const delay = (layer.delay ?? 0) * 1000 + extra;
  const r = Math.max(0.3, layer.size) * TILE;
  const rand = seeded(seed);
  const n = Math.min(40, layer.count ?? 16);
  const drops = Array.from({ length: n }, (_, i) => {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * r;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, t: (i / n) * 0.6 + rand() * 0.15 };
  });
  useAnimate(
    ref,
    (el) => {
      if (still) return fadeOnly(el, delay, ms);
      const fall = ms * 0.35;
      const anims: Animation[] = [];
      el.querySelectorAll(":scope > g").forEach((g, i) => {
        const drop = drops[i];
        if (!drop) return;
        const [streak, puff] = [g.querySelector("line"), g.querySelector("circle")] as unknown as HTMLElement[];
        const life = g.querySelector(":scope > g.board-fx-life") as unknown as HTMLElement | null;
        if (life && layer.curves && hasCurves(layer)) {
          // Each drop strays within the curves' variance by its own amount.
          anims.push(life.animate(curveFrames(layer.curves, { jitter: particleJitter(layer, i) }) as unknown as Keyframe[], { duration: fall + 300, delay: delay + drop.t * ms * 0.6, fill: "both" }));
        }
        anims.push(
          streak.animate([{ transform: "translate(-60px, -260px)", opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: "translate(0, 0)", opacity: 1, offset: 0.95 }, { transform: "translate(0,0)", opacity: 0 }], {
            duration: fall,
            delay: delay + drop.t * ms * 0.6,
            easing: "cubic-bezier(.5,0,1,1)",
            fill: "both",
          }),
          puff.animate([{ transform: "scale(0)", opacity: 0.9 }, { transform: "scale(1)", opacity: 0 }], { duration: 300, delay: delay + drop.t * ms * 0.6 + fall * 0.95, fill: "both" }),
        );
      });
      return anims;
    },
    [ms, delay, still, seed, JSON.stringify(layer.curves)],
  );
  const w = 2 + layer.size;
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <g ref={ref} opacity={layer.opacity}>
        {drops.map((d, i) => (
          <g key={i} transform={`translate(${d.x.toFixed(1)} ${d.y.toFixed(1)})`}>
            {/* Curves play on each drop over its own fall, like particles. */}
            <g className="board-fx-life" style={{ transformBox: "fill-box", transformOrigin: "center" }}>
              <line x1={12} y1={-40} x2={0} y2={0} stroke={layer.color} strokeWidth={w} strokeLinecap="round" style={{ opacity: 0 }} />
              <circle r={8 + layer.size * 2} fill={layer.color2 ?? layer.color} style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }} />
            </g>
          </g>
        ))}
      </g>
    </g>
  );
}

/** Fading copies of the character, trailing back the way they came (or to the left). */
export function Afterimage({ layer, at, from, still, delay: extra = 0 }: { layer: VfxLayer; at: Point; from?: Point; still: boolean; delay?: number }) {
  const ref = useRef<SVGGElement>(null);
  const ms = afterimageMs(layer);
  const delay = (layer.delay ?? 0) * 1000 + extra;
  const n = Math.max(1, Math.min(6, layer.count ?? 3));
  const deg = from ? heading(at, from) : 180;
  useAnimate(
    ref,
    (el) =>
      [...el.querySelectorAll("circle")].map((c, i) =>
        (c as unknown as HTMLElement).animate(
          still ? [{ opacity: 0 }, { opacity: 0.5 }, { opacity: 0 }] : [{ transform: "translateX(0)", opacity: 0 }, { transform: `translateX(${(i + 1) * 22 * Math.max(0.5, layer.size)}px)`, opacity: 0.7 - i * 0.1, offset: 0.3 }, { transform: `translateX(${(i + 1) * 30 * Math.max(0.5, layer.size)}px)`, opacity: 0 }],
          { duration: ms, delay: delay + i * 60, easing: "ease-out", fill: "both" },
        ),
      ),
    [ms, delay, still, n],
  );
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(${deg})`}>
      <g ref={ref} opacity={layer.opacity}>
        {Array.from({ length: n }, (_, i) => (
          <circle key={i} r={TILE * 0.36} fill={layer.color} stroke={layer.color} strokeWidth={4} fillOpacity={0.35} style={{ opacity: 0 }} />
        ))}
      </g>
    </g>
  );
}

/** A mark's shape, around (0, 0), `r` across. */
export function MarkShape({ layer, r, seed }: { layer: Pick<VfxLayer, "mark" | "color" | "opacity">; r: number; seed: string }) {
  const id = `mark-${seed.replace(/[^a-z0-9]/gi, "")}`;
  const c = layer.color;
  switch (layer.mark ?? "scorch") {
    case "crater":
      return (
        <>
          <circle r={r * 0.9} fill={c} opacity={0.55} />
          <circle r={r * 0.9} fill="none" stroke="#000" strokeOpacity={0.5} strokeWidth={r * 0.12} />
          <circle r={r * 0.55} fill="#000" opacity={0.35} />
        </>
      );
    case "splatter": {
      const rand = seeded(seed);
      return (
        <>
          <circle r={r * 0.45} fill={c} />
          {Array.from({ length: 9 }, (_, i) => {
            const a = rand() * Math.PI * 2;
            const d = r * (0.45 + rand() * 0.55);
            return <circle key={i} cx={Math.cos(a) * d} cy={Math.sin(a) * d} r={r * (0.06 + rand() * 0.12)} fill={c} />;
          })}
        </>
      );
    }
    case "frost":
      return (
        <g stroke={c} strokeWidth={r * 0.06} strokeLinecap="round">
          <circle r={r * 0.8} fill={c} fillOpacity={0.25} stroke="none" />
          {[0, 60, 120].map((a) => (
            <line key={a} x1={-r * 0.8} y1={0} x2={r * 0.8} y2={0} transform={`rotate(${a})`} />
          ))}
        </g>
      );
    case "rune":
      return (
        <g fill="none" stroke={c} strokeWidth={r * 0.06}>
          <circle r={r * 0.85} />
          <circle r={r * 0.6} />
          <path d={`M 0 ${-r * 0.6} L ${r * 0.52} ${r * 0.3} L ${-r * 0.52} ${r * 0.3} Z`} />
        </g>
      );
    default:
      return (
        <>
          <defs>
            <radialGradient id={id}>
              <stop offset="0%" stopColor={c} stopOpacity={1} />
              <stop offset="55%" stopColor={c} stopOpacity={0.7} />
              <stop offset="100%" stopColor={c} stopOpacity={0} />
            </radialGradient>
          </defs>
          <ellipse rx={r} ry={r * 0.8} fill={`url(#${id})`} />
        </>
      );
  }
}

/** A Mark appearing: it fades in and settles. (On the map it then stays on the mark layer for its rounds.) */
export function DecalIn({ layer, at, still, seed, stay = false, delay: extra = 0 }: { layer: VfxLayer; at: Point; still: boolean; seed: string; stay?: boolean; delay?: number }) {
  const ref = useRef<SVGGElement>(null);
  const ms = decalMs(layer);
  const delay = (layer.delay ?? 0) * 1000 + extra;
  useAnimate(
    ref,
    (el) => [
      el.animate(
        still
          ? [{ opacity: 0 }, { opacity: 1 }]
          : stay
            ? [{ transform: "scale(0.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }]
            : [{ transform: "scale(0.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: 0.3 }, { transform: "scale(1)", opacity: 1, offset: 0.8 }, { opacity: 0 }],
        { duration: ms, delay, fill: "both" },
      ),
    ],
    [ms, delay, still, stay],
  );
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      <g ref={ref} style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }} opacity={layer.opacity}>
        <MarkShape layer={layer} r={Math.max(0.3, layer.size) * TILE * 0.6} seed={seed} />
      </g>
    </g>
  );
}
