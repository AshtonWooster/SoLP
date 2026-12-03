import { useLayoutEffect, useRef, type RefObject } from "react";
import { motionOff } from "../prefs.ts";

/** The app's ease-out curve (--ease-out in styles.css), for animations started from code. */
export const EASE_OUT = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/**
 * FLIP: after each render, anything in `els` that moved slides from where it was to where it is
 * now, instead of jumping. It animates the `translate` property, so a transform the element
 * already has (hover, selection) is left alone. Skipped when motion is off.
 */
export function useFlip<T extends HTMLElement>(els: RefObject<Map<string, T>>, duration = 250) {
  const last = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const map = els.current;
    if (!map) return;
    const off = motionOff();
    const seen = new Map<string, { x: number; y: number }>();
    for (const [id, el] of map) {
      const now = { x: el.offsetLeft, y: el.offsetTop };
      seen.set(id, now);
      const was = last.current.get(id);
      if (off || !was || typeof el.animate !== "function" || (was.x === now.x && was.y === now.y)) continue;
      el.animate([{ translate: `${was.x - now.x}px ${was.y - now.y}px` }, { translate: "0 0" }], { duration, easing: EASE_OUT });
    }
    last.current = seen;
  });
}

/** A token or card dropping into place with a small settle. */
export const SETTLE_IN: Keyframe[] = [
  { opacity: 0, scale: "1.25", offset: 0 },
  { opacity: 1, scale: "0.94", offset: 0.7 },
  { opacity: 1, scale: "1", offset: 1 },
];
