import type { ReactNode } from "react";

/**
 * The theme's loader: three marks the active theme draws its own way (motes of light in the
 * Library, a scanning bar at Reception, and so on, in themes.css). Screen readers hear the label.
 */
export function Loader({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className={`loader loader-${size}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** A whole screen that's still loading. */
export function PageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <main className="center page-loader" role="status" aria-live="polite">
      <Loader />
      <span className="loader-label">{label}</span>
    </main>
  );
}

/** A part of a screen that's still loading. */
export function InlineLoader({ label = "Loading" }: { label?: string }) {
  return (
    <p className="inline-loader muted" role="status" aria-live="polite">
      <Loader size="sm" />
      <span>{label}</span>
    </p>
  );
}

/** Grey shapes where a list will appear, so the layout doesn't jump when it arrives. */
export function Skeleton({ rows = 3, kind = "row", children }: { rows?: number; kind?: "row" | "card"; children?: ReactNode }) {
  return (
    <div className={`skeleton skeleton-${kind}s`} role="status" aria-live="polite" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={`skeleton-${kind}`} style={{ animationDelay: `${i * 90}ms` }} />
      ))}
      {children}
    </div>
  );
}
