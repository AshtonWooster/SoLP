import { useState } from "react";
import { Wifi } from "lucide-react";
import { cleanRelayProtocol, judgeConnection, parseCandidate, verdictText, WEBRTC_OFF, type Candidate, type CheckResult } from "../../shared/connectionCheck.ts";
import { checkIceServers, prepareRelay, webrtcAvailable } from "../net/rtc.ts";
import { StableLabel } from "./StableLabel.tsx";

/**
 * Gathers this device's network addresses with two STUN servers and the relay (shared/connectionCheck.ts).
 * Waits long enough for the relay over TLS on a slow VPN.
 */
async function runCheck(timeoutMs = 10_000): Promise<CheckResult> {
  if (!webrtcAvailable()) return WEBRTC_OFF;
  await prepareRelay();
  let pc: RTCPeerConnection;
  try {
    pc = new RTCPeerConnection({ iceServers: checkIceServers() });
  } catch {
    return WEBRTC_OFF;
  }
  const found: Candidate[] = [];
  try {
    pc.createDataChannel("check");
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      pc.onicecandidate = (e) => {
        if (!e.candidate) return (clearTimeout(timer), resolve());
        const c = parseCandidate(e.candidate.candidate);
        // How it reached the relay (UDP, TCP or TLS), where the browser says.
        const via = cleanRelayProtocol((e.candidate as RTCIceCandidate & { relayProtocol?: unknown }).relayProtocol);
        if (c) found.push(c.type === "relay" && via ? { ...c, relayProtocol: via } : c);
      };
      void pc.createOffer().then((o) => pc.setLocalDescription(o));
    });
  } finally {
    pc.close();
  }
  return judgeConnection(found);
}

/** "Test my connection": tells a player before session night whether their network can reach the table. */
export function ConnectionCheck({ compact = false }: { compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult>();
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      setResult(await runCheck());
    } catch {
      setError("This browser couldn't run the test.");
    } finally {
      setBusy(false);
    }
  };
  const said = result && verdictText(result);
  return (
    <div className={"connection-check" + (compact ? " compact" : "")} data-verdict={result?.verdict}>
      {!compact && <h3>Connection</h3>}
      {!compact && !result && <p className="muted small">Check this device can reach the table before session night.</p>}
      <button type="button" onClick={run} disabled={busy}>
        <Wifi aria-hidden="true" /> <StableLabel labels={["Test my connection", "Testing…"]} show={busy ? 1 : 0} />
      </button>
      {said && (
        <div className="connection-result" role="status">
          <strong>{said.title}</strong>
          <p className="small">{said.text}</p>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
