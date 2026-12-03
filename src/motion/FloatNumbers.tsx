import { useEffect, useRef, useState } from "react";
import { motionOff } from "../prefs.ts";
import { deltaKind, deltaLabel, diffWatched, type Delta, type Watched } from "./deltas.ts";

const LIFETIME = 1100;
let nextId = 1;

/**
 * The resource changes to float up right now. `reset` (such as the map's id) starts over without
 * floating anything, so opening another map doesn't count as everyone being hit.
 */
export function useResourceDeltas(watched: Watched[], reset?: string): Delta[] {
  const prev = useRef(new Map<string, number>());
  const lastReset = useRef(reset);
  const [live, setLive] = useState<Delta[]>([]);
  const sig = watched.map((w) => `${w.owner}:${w.key}=${w.value}`).join("|");
  useEffect(() => {
    if (lastReset.current !== reset) prev.current = new Map();
    lastReset.current = reset;
    const { deltas, seen } = diffWatched(prev.current, watched, () => nextId++);
    prev.current = seen;
    if (!deltas.length || motionOff()) return;
    setLive((l) => [...l, ...deltas]);
    const ids = new Set(deltas.map((d) => d.id));
    // Not cleared on the next change: each batch leaves on its own time.
    setTimeout(() => setLive((l) => l.filter((d) => !ids.has(d.id))), LIFETIME);
    // `sig` stands for `watched`: it changes exactly when a value does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, reset]);
  return live;
}

/** The numbers floating off something (a token, a resource tile). */
export function FloatNumbers({ items }: { items: Delta[] }) {
  if (!items.length) return null;
  return (
    <span className="float-numbers" aria-hidden="true">
      {items.map((d, i) => (
        <span key={d.id} className={`float-num ${deltaKind(d)}`} style={{ animationDelay: `${i * 80}ms` }}>
          {deltaLabel(d.amount)}
        </span>
      ))}
    </span>
  );
}
