// "Test my connection" (src/components/ConnectionCheck.tsx): what this device's network allows,
// read from the addresses WebRTC finds for it. No other device is involved and nothing is saved.
//
// - A "srflx" address (from a STUN server) means the device can reach the internet over UDP, so a
//   direct connection to the GM's browser usually works.
// - If two STUN servers see the same local port mapped to different public ports, the router is a
//   "symmetric NAT", which usually blocks direct connections: those devices need the relay.
// - A "relay" address means the TURN relay answered, so the device can connect through it.

export interface Candidate {
  type: "host" | "srflx" | "prflx" | "relay";
  address: string;
  port: number;
  /** For srflx: the local port it maps (relatedPort). */
  relatedPort?: number;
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

export type Verdict = "direct" | "relay" | "blocked";

export interface CheckResult {
  verdict: Verdict;
  /** Found any public address through STUN. */
  internet: boolean;
  /** Two STUN servers saw different public ports for one local port. */
  symmetric: boolean;
  /** The relay answered. */
  relay: boolean;
}

/** What the addresses found say about this network. */
export function judgeConnection(cands: Candidate[]): CheckResult {
  const srflx = cands.filter((c) => c.type === "srflx");
  const relay = cands.some((c) => c.type === "relay");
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
  return { verdict, internet, symmetric, relay };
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
  if (r.verdict === "relay") {
    return {
      title: "You can play, through the relay",
      text: "This network blocks direct connections, so SoLP will send your table through its relay. It works the same, just a moment slower to connect.",
    };
  }
  return {
    title: "This network may block the table",
    text: "Direct connections look blocked here and the relay didn't answer. Try another network (switch the phone between Wi-Fi and mobile data), or tell the site's owner.",
  };
}
