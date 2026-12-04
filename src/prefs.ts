import { useSyncExternalStore } from "react";
import { DEFAULT_PREFS, prefsOf, type Prefs } from "../shared/prefs.ts";

const KEY = "solp-prefs";
let current: Prefs = DEFAULT_PREFS;
const listeners = new Set<() => void>();

/** The preferences this device used last, so the page opens with them before the account loads. */
export function savedPrefs(): Prefs {
  try {
    return prefsOf(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return DEFAULT_PREFS;
  }
}

/** Applies the preferences: styles key off <html data-motion> and <html data-ambient>. */
export function applyPrefs(prefs: Prefs) {
  current = prefs;
  const root = document.documentElement;
  root.dataset.motion = prefs.reduceMotion ? "reduced" : "full";
  root.dataset.ambient = prefs.ambient ? "on" : "off";
  root.dataset.text = prefs.largeText ? "large" : "normal";
  root.dataset.colorblind = prefs.colorblind ? "on" : "off";
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Private windows can refuse storage; the account's preferences still apply once they load.
  }
  listeners.forEach((l) => l());
}

export const currentPrefs = () => current;

/** React hook: the current preferences, re-rendering when they change. */
export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    currentPrefs,
    () => DEFAULT_PREFS,
  );
}

/** Whether animations should be skipped: the in-app switch, or the device's own setting. */
export function motionOff(): boolean {
  if (current.reduceMotion) return true;
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** A short buzz, only when the person turned vibration on and the phone allows it. */
export function buzz(pattern: number | number[] = 60) {
  if (!current.vibrate) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Some browsers throw instead of ignoring it.
  }
}
