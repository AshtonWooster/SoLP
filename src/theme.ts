import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, isLightTheme, themeOf, type ThemeId } from "../shared/account.ts";

const KEY = "solp-theme";
const THEME_COLOR: Record<ThemeId, string> = {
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
  root.dataset.theme = theme;
  // index.html paints this before the app loads; keep it in step so a theme change repaints the edges too.
  root.style.background = THEME_COLOR[theme];
  const tone = isLightTheme(theme) ? "light" : "dark";
  root.dataset.tone = tone;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private windows can refuse storage; the account's theme still applies once it loads.
  }
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme, light: tone === "light" } }));
}

/** The theme showing right now, read off <html data-theme>. */
export function currentThemeId(): ThemeId {
  return themeOf(document.documentElement.dataset.theme);
}

/** React hook: the theme showing right now, re-rendering when it changes. For the few touches only one theme draws. */
export function useThemeId(): ThemeId {
  return useSyncExternalStore(onThemeChange, currentThemeId, () => DEFAULT_THEME);
}
