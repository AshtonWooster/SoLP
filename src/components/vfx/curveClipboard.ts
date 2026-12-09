// Copied curves and saved curve presets for the VFX editor's Advanced mode. Both stay on this device
// (localStorage), so they never touch the database: copy on one layer, paste on another, even in
// another VFX or game.
import { useSyncExternalStore } from "react";
import { cleanClip, cleanPreset, MAX_SAVED_PRESETS, type CurveClip, type CurvePreset } from "../../../shared/vfx.ts";

const CLIP_KEY = "solp.vfxCurveClip";
const PRESETS_KEY = "solp.vfxCurvePresets";
const listeners = new Set<() => void>();

function read<T>(key: string, clean: (raw: unknown) => T): T {
  try {
    return clean(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return clean(null);
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing: it lasts until the page closes (below).
  }
}

let clip: CurveClip | undefined = read(CLIP_KEY, cleanClip);
let presets: CurvePreset[] = read(PRESETS_KEY, (raw) => (Array.isArray(raw) ? raw.map(cleanPreset).filter((p): p is CurvePreset => !!p).slice(0, MAX_SAVED_PRESETS) : []));
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function copyCurves(next: CurveClip) {
  clip = next;
  write(CLIP_KEY, next);
  emit();
}

/** Saves a preset; one with the same name and property is replaced. Newest first, at most MAX_SAVED_PRESETS. */
export function savePreset(p: CurvePreset) {
  const clean = cleanPreset(p);
  if (!clean) return;
  presets = [clean, ...presets.filter((x) => !(x.name === clean.name && x.prop === clean.prop))].slice(0, MAX_SAVED_PRESETS);
  write(PRESETS_KEY, presets);
  emit();
}

export function deletePreset(p: CurvePreset) {
  presets = presets.filter((x) => !(x.name === p.name && x.prop === p.prop));
  write(PRESETS_KEY, presets);
  emit();
}

export const useCurveClip = () => useSyncExternalStore(subscribe, () => clip);
export const useSavedPresets = () => useSyncExternalStore(subscribe, () => presets);
