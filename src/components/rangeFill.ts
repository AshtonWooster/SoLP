/**
 * How much of a slider's track is filled, as a CSS percentage. The fill runs the whole track, so
 * it is empty at the minimum and full at the maximum, and in between it ends under the thumb.
 */
export function rangeFill(value: number, min: number, max: number): string {
  if (!(max > min) || !Number.isFinite(value)) return "0%";
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return `${Math.round(t * 10000) / 100}%`;
}
