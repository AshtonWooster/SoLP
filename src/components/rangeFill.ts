/**
 * How much of a slider's track is filled, as a CSS percentage. The fill runs the whole track, so
 * it is empty at the minimum and full at the maximum, and in between it ends under the thumb.
 */
export function rangeFill(value: number, min: number, max: number): string {
  if (!(max > min) || !Number.isFinite(value)) return "0%";
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return `${Math.round(t * 10000) / 100}%`;
}

/** Where the value sits along the track, 0 at the minimum to 1 at the maximum (the same clamping as rangeFill). */
export function rangeAt(value: number, min: number, max: number): number {
  if (!(max > min) || !Number.isFinite(value)) return 0;
  return Math.round(Math.min(1, Math.max(0, (value - min) / (max - min))) * 10000) / 10000;
}
