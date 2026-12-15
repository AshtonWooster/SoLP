import { useEffect, useState, type ReactNode } from "react";

export function TextField({
  label,
  value,
  onChange,
  multiline,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? (
        <textarea value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

/** A number box that lets you clear it while typing and only reports valid numbers. */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  stepTo,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  /**
   * With this, the up/down arrows (and the arrow keys) jump to the value it gives instead of adding
   * step, while any number can still be typed. The browser's own spinner is swapped for two buttons.
   */
  stepTo?: (value: number, dir: 1 | -1) => number;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const input = (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      value={draft}
      min={min}
      max={max}
      step={stepTo ? "any" : step}
      onKeyDown={
        stepTo
          ? (e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              onChange(stepTo(value, e.key === "ArrowUp" ? 1 : -1));
            }
          : undefined
      }
      onWheel={stepTo ? (e) => e.currentTarget.blur() : undefined}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(n);
      }}
      onBlur={() => setDraft(String(value))}
    />
  );
  if (!stepTo) return input;
  const up = stepTo(value, 1);
  const down = stepTo(value, -1);
  return (
    <span className="snap-number">
      {input}
      <span className="snap-number-arrows">
        <button type="button" tabIndex={-1} aria-label={label ? `Raise ${label}` : "Up"} disabled={up === value} onClick={() => onChange(up)}>
          ▲
        </button>
        <button type="button" tabIndex={-1} aria-label={label ? `Lower ${label}` : "Down"} disabled={down === value} onClick={() => onChange(down)}>
          ▼
        </button>
      </span>
    </span>
  );
}

/** − value + buttons, big enough to tap on a phone. */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 99,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  return (
    <span className="stepper">
      <button type="button" aria-label={`Lower ${label}`} onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}>
        −
      </button>
      <span className="stepper-value">{value}</span>
      <button type="button" aria-label={`Raise ${label}`} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}>
        +
      </button>
    </span>
  );
}

export function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="sheet-section" id={id}>
      <h2>{title}</h2>
      {intro && <p className="muted">{intro}</p>}
      {children}
    </section>
  );
}
