/** How wide an effect's hover card is (EffectTip.tsx). */
export const TIP_WIDTH = 260;

/** Where an effect's card goes: under its name, or above it near the bottom of the screen; never off an edge. */
export function tipPosition(r: { left: number; top: number; bottom: number }, view: { width: number; height: number }): { left: number; top?: number; bottom?: number } {
  const left = Math.max(8, Math.min(r.left, view.width - TIP_WIDTH - 8));
  return r.bottom + 160 < view.height ? { left, top: r.bottom + 6 } : { left, bottom: view.height - r.top + 6 };
}
