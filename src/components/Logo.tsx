import { useId } from "react";

/**
 * SoLP's mark: a wide reading-room lantern whose flame is a seed of light.
 * It takes its golds from the theme's accent (see .solp-mark in shell.css), so it matches every theme.
 * `small` is the simplified cut drawn for 16 to 48 px; the full cut has the panels, glow and inner flame.
 * The static copies (favicons, app icons, docs/brand) are the same drawing in the Library Hall gold.
 */
export function Logo({ small = false, className = "", title }: { small?: boolean; className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  const g = `url(#${id}g)`;
  const glow = `url(#${id}l)`;
  return (
    <svg
      className={`solp-mark ${className}`.trim()}
      viewBox="0 0 100 100"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="55" y2="100">
          <stop offset="0" style={{ stopColor: "var(--mk-hi)" }} />
          <stop offset=".55" style={{ stopColor: "var(--mk-mid)" }} />
          <stop offset="1" style={{ stopColor: "var(--mk-lo)" }} />
        </linearGradient>
        <radialGradient id={`${id}l`} cx=".5" cy=".5" r=".5">
          <stop offset="0" style={{ stopColor: "var(--mk-hi)", stopOpacity: 0.9 }} />
          <stop offset=".45" style={{ stopColor: "var(--mk-mid)", stopOpacity: 0.35 }} />
          <stop offset="1" style={{ stopColor: "var(--mk-mid)", stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      {small ? (
        <>
          <path d="M50 2 L74 16 H26 Z" fill={g} />
          <path d="M10 18 H90 L82 28 H18 Z" fill={g} />
          <path d="M20 30 H80 V78 H20 Z" fill="var(--mk-glass)" stroke={g} strokeWidth="6" />
          <path d="M36 30 V78 M64 30 V78" stroke={g} strokeWidth="5" />
          <path d="M50 39.4 C61.04 52 63.8 58 63.8 61 A13.8 13.8 0 0 1 36.2 61 C36.2 58 38.96 52 50 39.4 Z" fill="var(--mk-hi)" />
          <path d="M12 80 H88 L80 92 H20 Z" fill={g} />
        </>
      ) : (
        <>
          <circle cx="50" cy="54" r="46" fill={glow} opacity="0.5" />
          <circle cx="50" cy="5" r="3" fill={g} />
          <path d="M50 7 L72 18 H28 Z" fill={g} />
          <path d="M12 20 H88 L82 27 H18 Z" fill={g} />
          <path d="M16 29 H84" stroke="var(--mk-mid)" strokeWidth="1" />
          <path d="M20 31 L32 31 V78 L20 78 Z M68 31 L80 31 V78 L68 78 Z" fill="var(--mk-side)" stroke={g} strokeWidth="1.6" />
          <path d="M32 31 H68 V78 H32 Z" fill="var(--mk-glass)" stroke={g} strokeWidth="2.6" />
          <path d="M26 31 V78 M74 31 V78" stroke="var(--mk-mid)" strokeWidth=".7" opacity=".7" />
          <path d="M20 40 L26 31 M80 40 L74 31 M32 40 L38 31 M68 40 L62 31 M32 69 L38 78 M68 69 L62 78" stroke={g} strokeWidth="1.4" />
          <circle cx="50" cy="56" r="17" fill={glow} />
          <path d="M50 36.92 C62.512 51.2 65.64 58 65.64 61.4 A15.64 15.64 0 0 1 34.36 61.4 C34.36 58 37.488 51.2 50 36.92 Z" fill={g} />
          <path d="M50 49.84 C56.624 57.4 58.28 61 58.28 62.8 A8.28 8.28 0 0 1 41.72 62.8 C41.72 61 43.376 57.4 50 49.84 Z" fill="var(--mk-core)" />
          <path d="M14 80 H86 L80 87 H20 Z" fill={g} />
          <path d="M28 89 H72 L66 95 H34 Z" fill={g} />
        </>
      )}
    </svg>
  );
}
