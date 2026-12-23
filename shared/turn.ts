// TURN relay credentials (Cloudflare Realtime TURN). Most devices reach the GM's browser directly;
// some networks (many phone carriers, strict school or office Wi-Fi) block that, and those devices
// need a relay. The relay's credentials are short-lived: the turnServers Cloud Function asks
// Cloudflare for a fresh set with the project's secret key, so no lasting credential is ever in the
// website's code. Each device asks at most once per TURN_TTL_S and keeps them (src/net/rtc.ts).

/** How long a set of credentials works: six hours covers a long session. */
export const TURN_TTL_S = 6 * 60 * 60;

/** Ask again this long before they run out, so a connection never starts with credentials about to end. */
export const TURN_REFRESH_EARLY_MS = 15 * 60 * 1000;

/** With no relay set up (the secrets are unset or "none"), devices wait this long before asking again. */
export const TURN_UNSET_RETRY_S = 60 * 60;

/** Cloudflare's endpoint for a set of ICE servers (STUN and TURN) for one key. */
export const cloudflareIceUrl = (keyId: string) => `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`;

/** What the turnServers function gives a device. */
export interface TurnReply {
  iceServers: IceServer[];
  /** Seconds until the credentials stop working (or until it's worth asking again when there are none). */
  ttl: number;
}

/** RTCIceServer, without depending on the browser's types (the Cloud Functions use this too). */
export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

/** A secret counts as set unless it's empty or the placeholder "none" (README, "Players who can't connect"). */
export function secretIsSet(value: string | undefined): value is string {
  const v = (value ?? "").trim();
  return v !== "" && v.toLowerCase() !== "none";
}

/** Browsers refuse port 53 (the DNS port); Cloudflare lists some URLs on it, so they're left out. */
function usableUrl(url: string): boolean {
  if (!/^(stun|turn|turns):/i.test(url)) return false;
  const port = url.replace(/^[a-z]+:/i, "").split("?")[0].match(/:(\d+)$/)?.[1];
  return port !== "53";
}

/**
 * The ICE servers out of Cloudflare's answer, cleaned: `{ iceServers: [...] }` (or one object instead
 * of a list, as an older endpoint gave), only stun/turn/turns URLs, no port 53, and strings only.
 */
export function cleanIceServers(answer: unknown): IceServer[] {
  const raw = (answer as { iceServers?: unknown; result?: { iceServers?: unknown } } | null)?.iceServers ?? (answer as { result?: { iceServers?: unknown } } | null)?.result?.iceServers;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const out: IceServer[] = [];
  for (const s of list.slice(0, 8)) {
    if (!s || typeof s !== "object") continue;
    const { urls, username, credential } = s as { urls?: unknown; username?: unknown; credential?: unknown };
    const all = (Array.isArray(urls) ? urls : [urls]).filter((u): u is string => typeof u === "string" && u.length < 300);
    const good = all.filter(usableUrl);
    if (!good.length) continue;
    const server: IceServer = { urls: good };
    if (typeof username === "string") server.username = username;
    if (typeof credential === "string") server.credential = credential;
    out.push(server);
  }
  return out;
}

/** A device's saved reply, and when it got it. */
export interface SavedTurn {
  reply: TurnReply;
  at: number;
}

/** Whether a saved reply can still be used at `now`, or it's time to ask the function again. */
export function savedTurnFresh(saved: SavedTurn | undefined, now: number): saved is SavedTurn {
  if (!saved || !Array.isArray(saved.reply?.iceServers) || !(saved.reply.ttl > 0) || !(saved.at <= now)) return false;
  return now < saved.at + saved.reply.ttl * 1000 - TURN_REFRESH_EARLY_MS;
}

// ---- Gathering addresses before the handshake (src/net/rtc.ts gathered()) ----
// The whole offer or answer goes out as one Firestore write, so it has to wait for the addresses.
// Most come within a second; the relay's can take longer on a slow VPN, and an offer sent without
// it leaves a device behind a strict network nothing to connect through.

/** The usual wait for addresses. */
export const GATHER_MS = 4000;
/** With a relay set up but its address not in yet, wait up to this long for it. */
export const RELAY_GATHER_MS = 10_000;

/** Whether to stop waiting for addresses and send what's been found. */
export function gatherDone(o: { elapsedMs: number; complete: boolean; relayExpected: boolean; sawRelay: boolean }): boolean {
  if (o.complete || o.elapsedMs >= RELAY_GATHER_MS) return true;
  if (o.elapsedMs < GATHER_MS) return false;
  return !o.relayExpected || o.sawRelay;
}

/** Whether a list of ICE servers has a TURN relay in it (any turn: or turns: URL). */
export function hasRelayServer(servers: { urls: string | string[] }[]): boolean {
  return servers.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(u)));
}
