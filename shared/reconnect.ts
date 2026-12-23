// How long a board or phone waits before trying the GM's screen again (src/net/client.ts).
// Each try writes a connection request to Firestore, so a device left open after the GM's screen
// died (a laptop asleep, a killed tab) backs off instead of writing one every few seconds all night.

/** The first wait, after one failed try. */
export const FIRST_RETRY_MS = 3000;
/** The longest wait between tries. */
export const MAX_RETRY_MS = 5 * 60_000;

/** The wait after `failures` failed tries in a row (1 or more): 3 s, 6 s, 12 s … up to 5 minutes. */
export function retryDelayMs(failures: number): number {
  const n = Math.max(1, Math.floor(Number(failures) || 1));
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.min(n - 1, 20));
}

/** What the device says while it waits: "Retrying…" at first, then when it will try next. */
export function retryMessage(delayMs: number): string {
  if (delayMs < 60_000) return "Can't reach the GM's screen. Retrying…";
  const min = Math.round(delayMs / 60_000);
  return `Can't reach the GM's screen. Trying again in ${min} minute${min === 1 ? "" : "s"}, or tap Try now.`;
}

/**
 * Whether a try uses the relay only (iceTransportPolicy "relay"). On some networks (VPN split
 * tunnels, flaky carrier NAT) a direct path half-works: picked, then lost. So every second try in
 * a row goes through the relay, and the ones between still try direct, in case the relay is down.
 */
export function relayOnlyTry(failures: number, relayReady: boolean): boolean {
  return relayReady && Math.floor(Number(failures) || 0) % 2 === 1;
}

/** What a device says when WebRTC is turned off in its browser: retrying can't help. */
export const WEBRTC_OFF_MESSAGE =
  "WebRTC is turned off in this browser, so it can't reach the GM's screen. A VPN extension, a privacy add-on or a browser setting usually does this: allow it for this site, or open SoLP in another browser.";
