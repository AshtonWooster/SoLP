import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from "react";
import type { Point } from "./drag.ts";

/*
 * Dragging something onto something else (a map into a folder, an asset onto the map, a Page onto
 * another weapon), with a mouse, pen or finger. The browser's own drag and drop does nothing on
 * phones and tablets, so this uses pointer events instead:
 *
 * - With a mouse or pen, the drag starts once the pointer moves a few pixels, so a click is still a click.
 * - With a finger, the drag starts after a short press and hold, so a swipe still scrolls the list.
 *
 * Put `dragSource(kind, payload)` on what is picked up and `dropTarget(kind, onDrop)` on where it
 * can land. While dragging, a copy of the item follows the pointer, the item itself dims
 * ([data-drag-lifted]), the target under the pointer lights up ([data-drop-over]), and a list
 * scrolls when the pointer nears its top or bottom edge.
 */

/** How long a finger holds still before the drag starts. */
export const HOLD_MS = 300;
/** How far a mouse or pen moves before a press turns into a drag. */
export const MOUSE_SLOP = 5;
/** How far a finger can wander during the hold before it counts as a scroll instead. */
export const TOUCH_SLOP = 8;

/** What a press has become so far: still a press, a drag, or (for a finger) a scroll or swipe. */
export function pressState(pointerType: string, heldMs: number, moved: number): "wait" | "drag" | "cancel" {
  if (pointerType === "touch") {
    if (moved > TOUCH_SLOP) return "cancel";
    return heldMs >= HOLD_MS ? "drag" : "wait";
  }
  return moved >= MOUSE_SLOP ? "drag" : "wait";
}

export interface DropSpec<P = unknown> {
  kind: string;
  /** Runs when the item is let go over this target, with where the pointer was on screen. */
  drop: (payload: P, at: Point) => void;
  /** Leave out to take anything of this kind. */
  accepts?: (payload: P) => boolean;
}

/**
 * The target an item lands on: the innermost one under the pointer that takes its kind and accepts
 * it. One that refuses it passes it on to the target around it.
 */
export function findDropTarget<N extends { parentElement: N | null }>(from: N | null, specOf: (node: N) => DropSpec<never> | undefined, kind: string, payload: unknown): N | null {
  for (let n = from; n; n = n.parentElement) {
    const spec = specOf(n) as DropSpec<unknown> | undefined;
    if (spec && spec.kind === kind && (!spec.accepts || spec.accepts(payload))) return n;
  }
  return null;
}

/** How far to scroll a list this frame, with the pointer at `pos` and the list from `start` to `end`. */
export function edgeScroll(pos: number, start: number, end: number, zone = 40, max = 14): number {
  const size = Math.min(zone, (end - start) / 3);
  if (size <= 0) return 0;
  if (pos < start + size) return -Math.ceil(max * Math.min(1, (start + size - pos) / size));
  if (pos > end - size) return Math.ceil(max * Math.min(1, (pos - (end - size)) / size));
  return 0;
}

const targets = new WeakMap<Element, DropSpec<never>>();
const wired = new WeakSet<Element>();
/** Pressing these inside a source uses them as usual instead of dragging. */
const NOT_A_HANDLE = "input, textarea, select, [contenteditable], [data-no-drag]";

interface Active {
  kind: string;
  payload: unknown;
  el: HTMLElement;
  pointerId: number;
  start: Point;
  last: Point;
  dragging: boolean;
  ghost?: HTMLElement;
  over?: Element | null;
  timer?: ReturnType<typeof setTimeout>;
  frame?: number;
  cleanup: () => void;
}
let active: Active | null = null;

/** Whether something is being dragged right now. */
export const isDragging = () => !!active?.dragging;

/**
 * A copy of the item to follow the pointer. It lives at the top of the page, so nothing clips it,
 * and takes each part's computed style along, since the rules that styled it there won't match.
 */
function makeGhost(el: HTMLElement): HTMLElement {
  const ghost = el.cloneNode(true) as HTMLElement;
  const copy = (from: Element, to: Element) => {
    const cs = getComputedStyle(from);
    const style = (to as HTMLElement).style;
    if (style) {
      for (const p of Array.from(cs)) style.setProperty(p, cs.getPropertyValue(p));
      // Nothing in the copy may catch the pointer, or the target under it would never be found.
      style.setProperty("pointer-events", "none");
    }
    for (let i = 0; i < from.children.length; i++) if (to.children[i]) copy(from.children[i], to.children[i]);
  };
  copy(el, ghost);
  const r = el.getBoundingClientRect();
  ghost.removeAttribute("id");
  ghost.removeAttribute("data-drag-source");
  ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  ghost.setAttribute("aria-hidden", "true");
  ghost.className += " drag-ghost";
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: "10000",
    opacity: "0.9",
    transition: "none",
    animation: "none",
    translate: "none",
    boxShadow: "0 10px 24px #000a",
    scale: "1.03",
  });
  document.body.appendChild(ghost);
  return ghost;
}

function scrollerAt(el: Element | null): Element | null {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return null;
}

function setOver(a: Active, next: Element | null) {
  if (a.over === next) return;
  a.over?.removeAttribute("data-drop-over");
  next?.setAttribute("data-drop-over", "");
  a.over = next;
}

function targetAt(a: Active, p: Point): Element | null {
  const under = document.elementFromPoint(p.x, p.y);
  return findDropTarget(under, (n) => targets.get(n), a.kind, a.payload);
}

function beginDrag(a: Active) {
  a.dragging = true;
  clearTimeout(a.timer);
  window.getSelection()?.removeAllRanges();
  a.ghost = makeGhost(a.el);
  a.el.setAttribute("data-drag-lifted", "");
  document.documentElement.classList.add("solp-dragging");
  // A finger doesn't get a pointer to follow, so a short buzz says the item is picked up.
  if (navigator.vibrate) navigator.vibrate(10);
  follow(a);
  const tick = () => {
    if (active !== a) return;
    const under = document.elementFromPoint(a.last.x, a.last.y);
    const box = scrollerAt(under);
    const r = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const dy = edgeScroll(a.last.y, r.top, r.bottom);
    if (dy) {
      if (box) box.scrollTop += dy;
      else window.scrollBy(0, dy);
      setOver(a, targetAt(a, a.last));
    }
    a.frame = requestAnimationFrame(tick);
  };
  a.frame = requestAnimationFrame(tick);
}

function follow(a: Active) {
  if (a.ghost) a.ghost.style.transform = `translate(${a.last.x - a.start.x}px, ${a.last.y - a.start.y}px)`;
  setOver(a, targetAt(a, a.last));
}

/** Swallows the click that comes right after a drag, so dropping an item doesn't also open it. */
function swallowNextClick() {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
}

function press(e: ReactPointerEvent<HTMLElement>, kind: string, payload: unknown) {
  if (active || e.button !== 0 || !e.isPrimary || (e.target as Element).closest(NOT_A_HANDLE)) return;
  const el = e.currentTarget;
  const pointerType = e.pointerType;
  const t0 = performance.now();
  const start = { x: e.clientX, y: e.clientY };
  const a: Active = { kind, payload, el, pointerId: e.pointerId, start, last: start, dragging: false, cleanup: () => {} };
  const mine = (ev: PointerEvent) => ev.pointerId === a.pointerId;
  const move = (ev: PointerEvent) => {
    if (!mine(ev)) return;
    a.last = { x: ev.clientX, y: ev.clientY };
    if (a.dragging) return follow(a);
    const state = pressState(pointerType, performance.now() - t0, Math.hypot(a.last.x - start.x, a.last.y - start.y));
    if (state === "cancel") finish(false);
    else if (state === "drag") beginDrag(a);
  };
  const up = (ev: PointerEvent) => {
    if (!mine(ev)) return;
    a.last = { x: ev.clientX, y: ev.clientY };
    finish(ev.type === "pointerup");
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key === "Escape" && a.dragging) {
      ev.preventDefault();
      finish(false);
    }
  };
  const finish = (dropped: boolean) => {
    a.cleanup();
    if (!a.dragging) return;
    const target = dropped ? targetAt(a, a.last) : null;
    setOver(a, null);
    a.ghost?.remove();
    a.el.removeAttribute("data-drag-lifted");
    document.documentElement.classList.remove("solp-dragging");
    if (a.frame) cancelAnimationFrame(a.frame);
    swallowNextClick();
    if (target) (targets.get(target) as DropSpec<unknown>).drop(payload, a.last);
  };
  a.cleanup = () => {
    clearTimeout(a.timer);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    window.removeEventListener("keydown", key, true);
    if (active === a) active = null;
  };
  active = a;
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  window.addEventListener("keydown", key, true);
  if (pointerType === "touch") a.timer = setTimeout(() => active === a && !a.dragging && beginDrag(a), HOLD_MS);
}

/**
 * Wires the listeners React can't add itself: once a finger has picked the item up, moving it must
 * not scroll the page, and holding it must not open the phone's long-press menu. They have to be
 * on the element before the touch starts, or the browser won't let them stop the scroll.
 */
function wire(el: HTMLElement | null) {
  if (!el || wired.has(el)) return;
  wired.add(el);
  el.addEventListener("touchmove", (ev) => active?.el === el && active.dragging && ev.cancelable && ev.preventDefault(), { passive: false });
  el.addEventListener("contextmenu", (ev) => active?.el === el && ev.preventDefault());
}

/** Props for something that can be picked up. Leave `enabled` false to make it an ordinary element. */
export function dragSource<P>(kind: string, payload: P, enabled = true) {
  if (!enabled) return {};
  return {
    ref: wire,
    "data-drag-source": "",
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => press(e, kind, payload),
    // No browser drag as well: it would cancel the pointer events this drag runs on.
    onDragStart: (e: ReactDragEvent) => e.preventDefault(),
  };
}

/** Props for somewhere an item of `kind` can be dropped. */
export function dropTarget<P>(kind: string, drop: (payload: P, at: Point) => void, accepts?: (payload: P) => boolean) {
  const spec = { kind, drop, accepts } as DropSpec<P>;
  return {
    ref: (el: HTMLElement | null) => {
      if (el) targets.set(el, spec as DropSpec<never>);
    },
    "data-drop-kind": kind,
  };
}
