// Map pings (shared/pings.ts): the pulses drawn on a map, and the gesture that drops one. A long
// press anywhere on the map (finger or mouse), or an Alt-click, pings that spot for everyone.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Ping } from "../../../shared/pings.ts";

/** How long a press must be held to ping. */
export const PING_HOLD_MS = 500;
/** Moving further than this (in px) while holding is a drag or a pan, not a ping. */
const HOLD_SLOP_PX = 10;

/** The pulses on one map: a ring that spreads out, a dot and the pinger's name. */
export function PingLayer({ pings, width, height }: { pings: Ping[]; width: number; height: number }) {
  if (!pings.length) return null;
  return (
    <div className="ping-layer" aria-live="polite">
      {pings.map((p) => (
        <span
          key={p.id}
          className="map-ping"
          style={{ left: `${(p.x / Math.max(1, width)) * 100}%`, top: `${(p.y / Math.max(1, height)) * 100}%`, ["--ping" as string]: p.color }}
          role="status"
          aria-label={`${p.name} pinged the map`}
        >
          <span className="map-ping-ring" />
          <span className="map-ping-ring late" />
          <span className="map-ping-dot" />
          <span className="map-ping-name">{p.name}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Pointer handlers for a map that pings on a long press or an Alt-click. A ping swallows the click
 * that follows it, so it never also moves a token or picks a tile. Missing `onPing`: no handlers.
 */
export function usePingGesture(box: RefObject<HTMLElement | null>, onPing: ((x: number, y: number) => void) | undefined, size: { width: number; height: number }) {
  const hold = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const swallow = useRef(false);
  const cancel = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  useEffect(() => cancel, []);
  if (!onPing) return {};
  const at = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return { x: ((clientX - r.left) / r.width) * size.width, y: ((clientY - r.top) / r.height) * size.height };
  };
  const fire = (clientX: number, clientY: number) => {
    const spot = at(clientX, clientY);
    if (!spot) return;
    swallow.current = true;
    onPing(spot.x, spot.y);
    navigator.vibrate?.(30);
  };
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      swallow.current = false;
      if (e.button !== 0) return cancel();
      if (e.altKey) {
        e.preventDefault();
        return fire(e.clientX, e.clientY);
      }
      // A second finger (a pinch) is never a ping.
      if (hold.current) return cancel();
      const { clientX, clientY } = e;
      hold.current = {
        id: e.pointerId,
        x: clientX,
        y: clientY,
        timer: setTimeout(() => {
          hold.current = null;
          fire(clientX, clientY);
        }, PING_HOLD_MS),
      };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const h = hold.current;
      if (h && e.pointerId === h.id && Math.hypot(e.clientX - h.x, e.clientY - h.y) > HOLD_SLOP_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClickCapture: (e: React.MouseEvent) => {
      if (!swallow.current) return;
      swallow.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    // A long press on a phone would open the browser's menu.
    onContextMenu: (e: React.MouseEvent) => {
      if (hold.current || swallow.current) e.preventDefault();
    },
  };
}
