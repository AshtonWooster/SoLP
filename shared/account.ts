// Account settings: each person's display name and the look of the app on their devices.

/**
 * Every theme is Project Moon styled. Library Hall is the house style: accounts that never picked a theme, and
 * accounts saved on the retired "classic" look, open in it.
 */
export const THEMES = ["library", "reception", "facility", "limbus", "backstreets", "daylight"] as const;
export type ThemeId = (typeof THEMES)[number];
export const DEFAULT_THEME: ThemeId = "library";

export const THEME_INFO: Record<ThemeId, { name: string; description: string }> = {
  library: { name: "Library Hall", description: "Warm umber and gold leaf, small caps, leather-dark Pages." },
  reception: { name: "Reception", description: "Steel black with cut corners and Pages that glow by rarity." },
  facility: { name: "Facility", description: "Containment monitors: phosphor green, amber warnings, scanlines." },
  limbus: { name: "Limbus", description: "Black lacquer, blood crimson and bone, with italic serif titles." },
  backstreets: { name: "Backstreets", description: "Concrete, rust and hazard tape, with stencilled signs." },
  daylight: { name: "Daylight", description: "A light background: paper-white panels and dark text. Pages stay dark." },
};

/** Themes with a light background. Everything else is dark. */
const LIGHT_THEMES: readonly ThemeId[] = ["daylight"];

/**
 * Whether a theme has a light background, for anything drawn to match it (such as the VFX preview box).
 * Pages also see it as <html data-tone="light" | "dark"> (src/theme.ts).
 */
export function isLightTheme(theme: ThemeId): boolean {
  return LIGHT_THEMES.includes(theme);
}

/** Any stored value, made safe: unknown, missing or retired themes ("classic") fall back to Library Hall. */
export function themeOf(value: unknown): ThemeId {
  return THEMES.includes(value as ThemeId) ? (value as ThemeId) : DEFAULT_THEME;
}

export const MAX_NAME = 32;

/** Trims and collapses spaces; the same limit the signup form and security rules use. */
export function cleanDisplayName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
}

/** Why a display name can't be saved, or "" when it can. */
export function displayNameError(name: string): string {
  const clean = cleanDisplayName(name);
  if (!clean) return "Enter a display name.";
  if (name.replace(/\s+/g, " ").trim().length > MAX_NAME) return `Keep it to ${MAX_NAME} characters.`;
  return "";
}
