// The credit line a copy from the Workshop keeps ("From the Workshop, by Ada · CC BY-NC 4.0"): set
// when a package is imported (shared/packages.ts) and kept by every editor's clean-up, so it stays
// with the copy and goes along when that copy is exported again.

/** Biggest credit line kept. */
export const CREDIT_MAX = 160;

/** A credit as stored on a copy, or undefined when there's none. */
export function cleanCredit(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\s+/g, " ").trim().slice(0, CREDIT_MAX);
  return s || undefined;
}

/** Copies the credit from `raw` onto a cleaned doc (or drops it from the doc when there's none). */
export function keepCredit<T extends object>(doc: T, raw: unknown): T {
  const c = cleanCredit((raw as { credit?: unknown } | null)?.credit);
  const out = doc as T & { credit?: string };
  if (c) out.credit = c;
  else delete out.credit;
  return out;
}
