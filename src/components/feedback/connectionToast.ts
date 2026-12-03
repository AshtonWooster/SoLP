import type { ToastKind } from "./toastStore.ts";

type Status = "waiting" | "connecting" | "connected" | "unreachable" | "closed";

/**
 * The toast for a change in the connection to the GM's screen, or null when the change isn't
 * worth one. Only changes after the device was at the table count: the first connect shows on
 * the waiting card instead.
 */
export function connectionToast(prev: Status, now: Status): { text: string; kind: ToastKind } | null {
  if (prev === now) return null;
  if (prev === "connected" && now === "unreachable") return { text: "Lost the GM's screen. Reconnecting…", kind: "bad" };
  if (prev === "connected" && now === "waiting") return { text: "The GM closed the table.", kind: "info" };
  if (prev === "connected" && now === "closed") return { text: "Disconnected from the table.", kind: "bad" };
  if ((prev === "unreachable" || prev === "connecting") && now === "connected") return { text: "Back at the table.", kind: "ok" };
  return null;
}
