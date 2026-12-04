import { cleanIceServers, savedTurnFresh, type IceServer, type SavedTurn } from "../../shared/turn.ts";
import { turnServersFn } from "../firebase.ts";

// Shared WebRTC settings for the host (GM screen) and the devices that connect to it.

/**
 * STUN lets two devices on different networks find a direct path to each other.
 * Some networks (many phone carriers, strict school/office Wi-Fi) block direct paths;
 * those need a TURN relay: short-lived Cloudflare credentials from the turnServers function
 * (shared/turn.ts), or fixed ones from the VITE_TURN_* variables (see README).
 */
const STUN: IceServer = { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] };

function fixedTurn(): IceServer[] {
  const turnUrls = import.meta.env.VITE_TURN_URLS as string | undefined;
  if (!turnUrls) return [];
  return [
    {
      urls: turnUrls.split(",").map((u) => u.trim()).filter(Boolean),
      username: import.meta.env.VITE_TURN_USERNAME as string | undefined,
      credential: import.meta.env.VITE_TURN_CREDENTIAL as string | undefined,
    },
  ];
}

const SAVED_KEY = "solp.turn";
let saved: SavedTurn | undefined;
let asking: Promise<void> | undefined;

function readSaved(): SavedTurn | undefined {
  if (saved) return saved;
  try {
    // Kept for this tab only: credentials don't outlive the visit on a shared device.
    return (saved = JSON.parse(sessionStorage.getItem(SAVED_KEY) ?? "null") ?? undefined);
  } catch {
    return undefined;
  }
}

/**
 * Gets relay credentials ready before a connection starts: from this tab's saved copy while it's
 * fresh, otherwise from the turnServers function (one call every few hours at most). Never fails
 * and never waits more than a few seconds: without a relay, devices still try a direct path.
 */
export function prepareRelay(timeoutMs = 4000): Promise<void> {
  if (fixedTurn().length || savedTurnFresh(readSaved(), Date.now())) return Promise.resolve();
  asking ??= turnServersFn()
    .then(({ data }) => {
      saved = { reply: { iceServers: cleanIceServers(data), ttl: Number(data.ttl) || 0 }, at: Date.now() };
      try {
        sessionStorage.setItem(SAVED_KEY, JSON.stringify(saved));
      } catch {
        // Private mode: keep it in memory only.
      }
    })
    .catch((err) => console.warn("No connection relay this time", err))
    .finally(() => (asking = undefined));
  return Promise.race([asking, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
}

function iceServers(): RTCIceServer[] {
  const fixed = fixedTurn();
  if (fixed.length) return [STUN, ...fixed];
  const now = Date.now();
  const relay = saved && now < saved.at + saved.reply.ttl * 1000 ? saved.reply.iceServers : [];
  return [STUN, ...relay];
}

/**
 * For "Test my connection" (src/components/ConnectionCheck.tsx): two separate STUN servers, so a
 * router that maps each to a different public port shows up, plus the relay when there is one.
 */
export function checkIceServers(): RTCIceServer[] {
  const relay = iceServers().slice(1);
  return [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun.cloudflare.com:3478" }, ...relay];
}

export function newPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers: iceServers() });
}

/**
 * Waits until the connection has gathered its network addresses, so the whole offer or
 * answer can be sent as one Firestore write (instead of one write per address).
 */
export function gathered(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => pc.iceGatheringState === "complete" && done();
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/** Signals older than this are ignored, so a stale request never connects. */
export const SIGNAL_MAX_AGE_MS = 60_000;

/** Handshakes left behind (a tab closed mid-connect) are deleted by Firestore after this long. */
export const SIGNAL_TTL_MS = 24 * 60 * 60 * 1000;
