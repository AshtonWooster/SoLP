/**
 * Toasts are for things that happen in the background and matter: losing or getting back the
 * connection to the GM's screen, a save that failed. Anything the person just did shows its result
 * where they did it instead, so toasts stay rare.
 */
export type ToastKind = "info" | "ok" | "bad";
export interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
}

const MAX = 3;
const LIFETIME = 5000;
let items: ToastItem[] = [];
let next = 1;
const listeners = new Set<(t: ToastItem[]) => void>();
const emit = () => listeners.forEach((l) => l(items));

/** Shows a toast. One with the same text replaces the old one instead of stacking. */
export function toast(text: string, kind: ToastKind = "info"): number {
  const id = next++;
  items = [...items.filter((t) => t.text !== text), { id, text, kind }].slice(-MAX);
  emit();
  setTimeout(() => dismissToast(id), LIFETIME);
  return id;
}

export function dismissToast(id: number) {
  if (!items.some((t) => t.id === id)) return;
  items = items.filter((t) => t.id !== id);
  emit();
}

/** The current toasts (for tests). */
export const currentToasts = () => items;

/** Calls fn with the toasts whenever they change; returns the unsubscribe. */
export function onToasts(fn: (t: ToastItem[]) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

