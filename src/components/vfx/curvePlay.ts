// Plays a layer's keyframe curves on an element with the Web Animations API, with the curves'
// variance (each key's spread): a one-time play rolls its amounts once; a looping one rolls new
// amounts each pass, so a looping flicker or spin never repeats exactly. Curves with no variance loop
// as one endless animation, exactly as before.
import { curveFrames, curveJitter, hasSpread, type CurveProp, type LayerCurves } from "../../../shared/vfx.ts";

export interface CurvePlayOptions {
  /** One pass, in ms. */
  duration: number;
  delay?: number;
  loop: boolean;
  /** Reduced motion: hold the layer part-way through its first pass. */
  still: boolean;
  fill?: FillMode;
  /** Same seed, same amounts (on every screen). Missing: a fresh roll each play, and each pass. */
  seed?: string;
}

/** Starts the curves; the returned function stops them. */
export function playCurves(el: Element, curves: LayerCurves, o: CurvePlayOptions): () => void {
  const spread = hasSpread(curves);
  const frames = (pass: number) => curveFrames(curves, spread ? { jitter: jitterFor(o.seed, pass) } : {}) as unknown as Keyframe[];
  const fill = o.fill ?? "both";
  if (!o.loop || !spread || o.still) {
    const anim = el.animate(frames(0), { duration: o.duration, delay: o.delay ?? 0, iterations: o.loop ? Infinity : 1, fill });
    if (o.still) {
      anim.pause();
      anim.currentTime = (o.delay ?? 0) + o.duration / 2;
    }
    return () => anim.cancel();
  }
  // Looping with variance: one pass at a time, each with its own roll.
  let anim: Animation | undefined;
  let stopped = false;
  const next = (pass: number) => {
    if (stopped) return;
    anim = el.animate(frames(pass), { duration: o.duration, delay: pass === 0 ? (o.delay ?? 0) : 0, fill });
    anim.onfinish = () => next(pass + 1);
  };
  next(0);
  return () => {
    stopped = true;
    anim?.cancel();
  };
}

const jitterFor = (seed: string | undefined, pass: number): Record<CurveProp, number> => curveJitter(seed === undefined ? undefined : `${seed}:${pass}`);
