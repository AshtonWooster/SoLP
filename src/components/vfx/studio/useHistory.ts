import { useCallback, useRef, useState } from "react";

const MAX_STEPS = 60;
/** Changes this close together (a slider being dragged) are one undo step. */
const MERGE_MS = 600;

/**
 * A value with undo and redo: kept on this screen only, so nothing extra is saved. `set` records a
 * step; quick runs of changes (dragging a slider) merge into one.
 */
export function useHistory<T>(initial: T) {
  const [value, setValue] = useState(initial);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const last = useRef(0);
  const current = useRef(initial);
  const [, bump] = useState(0);

  const set = useCallback((next: T) => {
    const now = Date.now();
    if (now - last.current > MERGE_MS) {
      past.current = [...past.current, current.current].slice(-MAX_STEPS);
    }
    last.current = now;
    future.current = [];
    current.current = next;
    setValue(next);
  }, []);
  /** Replace without a step (a change saved by someone else, or the first load). */
  const reset = useCallback((next: T) => {
    past.current = [];
    future.current = [];
    current.current = next;
    setValue(next);
    bump((n) => n + 1);
  }, []);
  const undo = useCallback((): T | undefined => {
    const prev = past.current.at(-1);
    if (prev === undefined) return undefined;
    past.current = past.current.slice(0, -1);
    future.current = [current.current, ...future.current];
    current.current = prev;
    last.current = 0;
    setValue(prev);
    return prev;
  }, []);
  const redo = useCallback((): T | undefined => {
    const next = future.current[0];
    if (next === undefined) return undefined;
    future.current = future.current.slice(1);
    past.current = [...past.current, current.current];
    current.current = next;
    last.current = 0;
    setValue(next);
    return next;
  }, []);
  return { value, set, reset, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0 };
}
