import { useEffect } from "react";

/**
 * Keeps the phone's screen on while `on` (the player screen during combat), so it doesn't dim mid-fight.
 * Browsers drop the lock when the page is hidden, so it's asked for again when the page comes back.
 */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!on || !wl) return;
    let lock: { release(): Promise<void> } | null = null;
    let gone = false;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      wl.request("screen").then(
        (l) => (gone ? void l.release() : (lock = l)),
        () => {}, // Refused (low battery, unsupported): the screen just dims as usual.
      );
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
