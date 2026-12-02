import type { CSSProperties, InputHTMLAttributes } from "react";
import { rangeFill } from "./rangeFill.ts";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "min" | "max"> & { value: number; min: number; max: number };

/** A slider whose track fills edge to edge: empty at the minimum, full at the maximum. */
export function RangeInput({ value, min, max, className, style, ...rest }: Props) {
  const fill = { "--fill": rangeFill(value, min, max) } as CSSProperties;
  return <input {...rest} type="range" className={className ? `range ${className}` : "range"} min={min} max={max} value={value} style={{ ...fill, ...style }} />;
}
