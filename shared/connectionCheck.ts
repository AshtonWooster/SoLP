// "Test my connection" (src/components/ConnectionCheck.tsx): what this device's network allows,
// read from the addresses WebRTC finds for it. No other device is involved and nothing is saved.
//
// - A "srflx" address (from a STUN server) means the device can reach the internet over UDP, so a
//   direct connection to the GM's browser usually works.
// - If two STUN servers see the same local port mapped to different public ports, the router is a
//   "symmetric NAT", which usually blocks direct connections: those devices need the relay.
// - A "relay" address means the TURN relay answered, so the device can connect through it. Which
//   way it reached the relay (UDP, TCP, or TLS on port 443) says how strict the network is.
// - No RTCPeerConnection at all means WebRTC is turned off in this browser (a VPN extension, a
//   privacy add-on or setting), and no relay can help.

export interface Candidate {
  type: "host" | "srflx" | "prflx" | "relay";
  address: string;
  port: number;
  /** For srflx: the local port it maps (relatedPort). */
  relatedPort?: number;
  /** For relay: how the device reached the relay (RTCIceCandidate.relayProtocol, where the browser gives it). */
  relayProtocol?: RelayProtocol;
}

export type RelayProtocol = "udp" | "tcp" | "tls";

/** The browser's relayProtocol, if it's one we know. */
export function cleanRelayProtocol(value: unknown): RelayProtocol | undefined {
  return value === "udp" || value === "tcp" || value === "tls" ? value : undefined;
}

/** One line of an ICE candidate ("candidate:… typ srflx raddr … rport …"), or undefined. */
export function parseCandidate(line: string): Candidate | undefined {
  const parts = line.replace(/^a=/, "").trim().split(/\s+/);
  if (parts.length < 8 || !parts[0].startsWith("candidate:")) return undefined;
  const type = parts[parts.indexOf("typ") + 1];
  if (type !== "host" && type !== "srflx" && type !== "prflx" && type !== "relay") return undefined;
  const port = Number(parts[5]);
  if (!Number.isFinite(port)) return undefined;
  const r = parts.indexOf("rport");
  const relatedPort = r > 0 ? Number(parts[r + 1]) : undefined;
  return { type, address: parts[4], port, ...(relatedPort !== undefined && Number.isFinite(relatedPort) ? { relatedPort } : {}) };
}

export type Verdict = "direct" | "relay" | "blocked" | "off";

export interface CheckResult {
  verdict: Verdict;
  /** Found any public address through STUN. */
  internet: boolean;
  /** Two STUN servers saw different public ports for one local port. */
  symmetric: boolean;
  /** The relay answered. */
  relay: boolean;
  /** How the device reached the relay, each way that worked (when the browser says). */
  relayVia: RelayProtocol[];
  /** WebRTC is turned off in this browser: nothing can connect. */
  webrtcOff?: boolean;
}

/** WebRTC turned off in this browser (no RTCPeerConnection to make). */
export const WEBRTC_OFF: CheckResult = { verdict: "off", internet: false, symmetric: false, relay: false, relayVia: [], webrtcOff: true };

/** What the addresses found say about this network. */
export function judgeConnection(cands: Candidate[]): CheckResult {
  const srflx = cands.filter((c) => c.type === "srflx");
  const relays = cands.filter((c) => c.type === "relay");
  const relay = relays.length > 0;
  const relayVia = (["udp", "tcp", "tls"] as const).filter((p) => relays.some((c) => c.relayProtocol === p));
  const byLocal = new Map<number, Set<number>>();
  for (const c of srflx) {
    if (c.relatedPort === undefined) continue;
    const ports = byLocal.get(c.relatedPort) ?? new Set<number>();
    ports.add(c.port);
    byLocal.set(c.relatedPort, ports);
  }
  const symmetric = [...byLocal.values()].some((p) => p.size > 1);
  const internet = srflx.length > 0;
  const verdict: Verdict = internet && !symmetric ? "direct" : relay ? "relay" : "blocked";
  return { verdict, internet, symmetric, relay, relayVia };
}

/** What to tell the person. */
export function verdictText(r: CheckResult): { title: string; text: string } {
  if (r.verdict === "direct") {
    return {
      title: "You're good to play",
      text: r.relay
        ? "This device can connect straight to the GM's screen, and the relay is there as a backup."
        : "This device can connect straight to the GM's screen.",
    };
  }
  if (r.verdict === "off") {
    return {
      title: "WebRTC is turned off in this browser",
      text: "SoLP needs it to reach the GM's screen. A VPN extension, a privacy add-on or a browser setting (\"WebRTC leak protection\") usually turns it off: allow it for this site, or open SoLP in another browser.",
    };
  }
  if (r.verdict === "relay") {
    // Only TCP or TLS reached the relay: the network (often a VPN or office Wi-Fi) blocks UDP.
    const webOnly = r.relayVia.length > 0 && !r.relayVia.includes("udp");
    return {
      title: "You can play, through the relay",
      text: webOnly
        ? "This network only lets ordinary web traffic through (common on VPNs and school or office Wi-Fi), so SoLP will send your table through its relay that way. It works the same, just a moment slower to connect."
        : "This network blocks direct connections, so SoLP will send your table through its relay. It works the same, just a moment slower to connect.",
    };
  }
  return {
    title: "This network may block the table",
    text: "Direct connections look blocked here and the relay didn't answer. If you're on a VPN, turn it off for a moment or let SoLP bypass it (split tunneling). Otherwise try another network (switch the phone between Wi-Fi and mobile data), or tell the site's owner.",
  };
}
