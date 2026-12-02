import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, isLightTheme, themeOf, type ThemeId } from "../shared/account.ts";
import { fontsAllowed } from "../shared/consent.ts";
import { onConsentChange, readConsent } from "./consent.ts";

const KEY = "solp-theme";
const FONTS: Partial<Record<ThemeId, string>> = {
  library: "family=Alegreya+Sans:wght@400;500;700&family=Cormorant+SC:wght@500;600;700",
  reception: "family=Barlow:wght@400;500;600;700&family=Chakra+Petch:wght@500;600;700&family=Saira+Condensed:wght@500;600;700;800",
  facility: "family=IBM+Plex+Mono:wght@500;600&family=IBM+Plex+Sans:wght@400;500;600&family=Rajdhani:wght@500;600;700",
  limbus: "family=Bodoni+Moda:ital,wght@0,500;0,700;1,500;1,700&family=Libre+Franklin:wght@400;500;600",
  backstreets: "family=Archivo:wght@400;500;600;700&family=Big+Shoulders+Stencil+Display:wght@600;700;800",
};
const THEME_COLOR: Record<ThemeId, string> = {
  classic: "#14110f",
  library: "#100c09",
  reception: "#07090c",
  facility: "#050807",
  limbus: "#0a0708",
  backstreets: "#121110",
  daylight: "#f3efe7",
};

/** Fired on window whenever the theme changes, so anything drawn to match it can follow. */
export const THEME_CHANGE_EVENT = "solp-themechange";

/** Whether the page is showing a light-background theme right now. */
export function themeIsLight(): boolean {
  return document.documentElement.dataset.tone === "light";
}

function onThemeChange(listener: () => void) {
  window.addEventListener(THEME_CHANGE_EVENT, listener);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, listener);
}

/** React hook: true while a light-background theme is showing, and re-renders when the theme changes. */
export function useLightTheme(): boolean {
  return useSyncExternalStore(onThemeChange, themeIsLight, () => false);
}

/** The theme this device used last, so the page opens in it before the account loads. */
export function savedTheme(): ThemeId {
  try {
    return themeOf(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** Switches the whole app's look: styles key off <html data-theme> (src/themes.css). */
export function applyTheme(theme: ThemeId) {
  const root = document.documentElement;
  if (theme === DEFAULT_THEME) delete root.dataset.theme;
  else root.dataset.theme = theme;
  const tone = isLightTheme(theme) ? "light" : "dark";
  root.dataset.tone = tone;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  // Google Fonts sees the visitor's IP address, so themed fonts wait for a yes in the cookie banner.
  const fonts = fontsAllowed(readConsent()) ? FONTS[theme] : undefined;
  if (fonts && !document.getElementById(`fonts-${theme}`)) {
    const link = document.createElement("link");
    link.id = `fonts-${theme}`;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?${fonts}&display=swap`;
    document.head.appendChild(link);
  }
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private windows can refuse storage; the account's theme still applies once it loads.
  }
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme, light: tone === "light" } }));
}

// A change in the cookie banner applies straight away: load the theme's fonts, or drop them.
onConsentChange((c) => {
  if (c.fonts) applyTheme(savedTheme());
  else document.querySelectorAll('link[id^="fonts-"]').forEach((l) => l.remove());
});
