import type { CSSProperties, InputHTMLAttributes } from "react";
import { rangeAt, rangeFill } from "./rangeFill.ts";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "min" | "max"> & { value: number; min: number; max: number };

/**
 * A slider that runs its whole width: the thumb reaches both ends of the track, and the fill ends
 * under the thumb's middle, so it is empty at the minimum and full at the maximum.
 */
export function RangeInput({ value, min, max, className, style, ...rest }: Props) {
  const fill = { "--fill": rangeFill(value, min, max), "--t": rangeAt(value, min, max) } as CSSProperties;
  return <input {...rest} type="range" className={className ? `range ${className}` : "range"} min={min} max={max} value={value} style={{ ...fill, ...style }} />;
}
