// The GM's screen notices players who can't connect to it (src/net/host.ts, src/screens/Gm.tsx).
// The host sees each connection request; when one never opens, that device didn't get through.
// One miss is normal (a phone that slept, a tab closed mid-connect), so the GM hears about someone
// only after two misses in a row without connecting, and only for recent ones. Nothing is saved.

/** Misses in a row before the GM hears about it. */
export const TROUBLE_MISSES = 2;
/** Misses older than this are forgotten. */
export const TROUBLE_FORGET_MS = 10 * 60_000;
/** A request whose connection hasn't opened after this long counts as a miss. */
export const OPEN_TIMEOUT_MS = 30_000;

export interface Trouble {
  name: string;
  misses: number;
  at: number;
}

/** A device of `uid` didn't get through. */
export function noteMiss(all: Map<string, Trouble>, uid: string, name: string, now: number): void {
  const t = all.get(uid);
  const fresh = t && now - t.at < TROUBLE_FORGET_MS;
  all.set(uid, { name, misses: fresh ? t.misses + 1 : 1, at: now });
}

/** A device of `uid` connected: its earlier misses don't matter now. */
export function noteConnected(all: Map<string, Trouble>, uid: string): void {
  all.delete(uid);
}

/** Who to tell the GM about, by name, A to Z. */
export function troubled(all: Map<string, Trouble>, now: number): string[] {
  const names = new Set<string>();
  for (const [uid, t] of all) {
    if (now - t.at >= TROUBLE_FORGET_MS) all.delete(uid);
    else if (t.misses >= TROUBLE_MISSES) names.add(t.name);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** "Sam", "Sam and Ada", "Sam, Ada and 2 others". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

/** The notice on the GM's screen. */
export function troubleText(names: string[]): string {
  const who = joinNames(names);
  const verb = names.length === 1 ? "is" : "are";
  return `${who} ${verb} having trouble connecting to your table. If you or they are on a VPN, turn it off for a moment or let SoLP bypass it. Test my connection, on the game page, shows what's blocking a device.`;
}

/** The GM's own browser has WebRTC turned off: nobody can connect. */
export const HOST_WEBRTC_OFF =
  "This browser has WebRTC turned off, so no phone or board can connect to your table. A VPN extension, a privacy add-on or a browser setting usually does this: allow it for this site, or host from another browser.";
