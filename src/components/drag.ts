import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

export interface Point {
  x: number;
  y: number;
}
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where a dragged popup ends up. `from` is its offset when the drag started, `box` where it was on
 * screen then, and `delta` how far the pointer has moved. It stays inside the window, and one too
 * big to fit keeps its top right corner on screen, so its close button is always in reach.
 */
export function dragOffset(from: Point, delta: Point, box: Box, view: { width: number; height: number }): Point {
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const left = clamp(box.left + delta.x, Math.min(0, view.width - box.width), view.width - box.width);
  const top = clamp(box.top + delta.y, 0, view.height - box.height);
  return { x: from.x + left - box.left, y: from.y + top - box.top };
}

/** Pressing on these inside a header uses them as usual instead of dragging. */
const NOT_A_HANDLE = "button, input, select, textarea, a, label, summary, [contenteditable]";

/**
 * Lets a popup or menu be moved by dragging its header. Put `ref` and `style` on the box and
 * `handle` on its header.
 */
export function useDrag<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T>(null);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    const box = ref.current;
    if (!box || e.button !== 0 || (e.target as Element).closest(NOT_A_HANDLE)) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const rect = box.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const from = offset;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) =>
      setOffset(dragOffset(from, { x: ev.clientX - start.x, y: ev.clientY - start.y }, rect, { width: window.innerWidth, height: window.innerHeight }));
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  return {
    ref,
    // --drag-y lets a box dragged down shrink its max-height to match, so it never runs off the bottom.
    style: offset.x || offset.y ? ({ translate: `${offset.x}px ${offset.y}px`, "--drag-y": `${Math.max(0, offset.y)}px` } as CSSProperties) : undefined,
    handle: { onPointerDown, "data-drag-handle": "" },
  };
}

/** Where a dragged row lands: the index whose slot the pointer is over, given each row's middle. */
export function sortTarget(mids: number[], from: number, pointer: number): number {
  let to = from;
  for (let i = 0; i < mids.length; i++) {
    if (i < from && pointer < mids[i]) return i;
    if (i > from && pointer > mids[i]) to = i;
  }
  return to;
}

/** How far each row moves aside while one is dragged from `from` to `to` (in rows: -1, 0 or 1). */
export function sortShift(index: number, from: number, to: number): -1 | 0 | 1 {
  if (from < to && index > from && index <= to) return -1;
  if (from > to && index >= to && index < from) return 1;
  return 0;
}

/**
 * A list you reorder by dragging, with a mouse, pen or finger (unlike the browser's own drag and
 * drop, which phones and tablets don't do). The row lifts and follows the pointer, the others slide
 * apart to show where it will land, and `onMove(id, to)` runs on release. Put `rowProps(id)` on
 * each row; pressing a button, input or link inside a row uses it as usual instead.
 */
export function useSortable(ids: string[], onMove?: (id: string, to: number) => void, axis: "y" | "x" = "y") {
  const rows = useRef(new Map<string, HTMLElement>());
  const [drag, setDrag] = useState<{ id: string; from: number; to: number; delta: number; size: number } | null>(null);
  const onPointerDown = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (!onMove || e.button !== 0 || (e.target as Element).closest(NOT_A_HANDLE)) return;
    const from = ids.indexOf(id);
    const el = e.currentTarget;
    const pos = (ev: { clientX: number; clientY: number }) => (axis === "y" ? ev.clientY : ev.clientX);
    const start = pos(e);
    const rects = ids.map((i) => rows.current.get(i)?.getBoundingClientRect());
    if (from < 0 || rects.some((r) => !r)) return;
    const mid = (r: DOMRect) => (axis === "y" ? r.top + r.height / 2 : r.left + r.width / 2);
    const mids = rects.map((r) => mid(r!));
    const own = rects[from]!;
    // The row's size plus the gap after it, so the others move by exactly one slot.
    const next = rects[from + 1] ?? rects[from - 1];
    const size = next ? Math.abs(mid(next) - mids[from]) : axis === "y" ? own.height : own.width;
    let started = false;
    let to = from;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const delta = pos(ev) - start;
      if (!started && Math.abs(delta) < 5) return;
      started = true;
      to = sortTarget(mids, from, mids[from] + delta);
      setDrag({ id, from, to, delta, size });
    };
    const end = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      setDrag(null);
      if (started && ev.type === "pointerup" && to !== from) onMove(id, to);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  const rowProps = (id: string) => {
    const index = ids.indexOf(id);
    const lifted = drag?.id === id;
    const shift = drag && !lifted ? sortShift(index, drag.from, drag.to) * drag.size : 0;
    const offset = lifted ? drag!.delta : shift;
    return {
      ref: (el: HTMLElement | null) => {
        if (el) rows.current.set(id, el);
        else rows.current.delete(id);
      },
      onPointerDown: onPointerDown(id),
      "data-sortable": onMove ? "" : undefined,
      "data-lifted": lifted ? "" : undefined,
      "data-sorting": drag && !lifted ? "" : undefined,
      style: offset ? ({ translate: axis === "y" ? `0 ${offset}px` : `${offset}px 0` } as CSSProperties) : undefined,
    };
  };
  return { rowProps, rows, dragging: drag?.id ?? null };
}
