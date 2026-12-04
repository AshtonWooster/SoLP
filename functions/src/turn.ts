// Short-lived TURN relay credentials from Cloudflare Realtime TURN (shared/turn.ts). Set up with
// two secrets (README, "Players who can't connect"); until then this answers with no relay, and
// devices connect directly as before.
import { HttpsError } from "firebase-functions/v2/https";
import { cleanIceServers, cloudflareIceUrl, secretIsSet, TURN_TTL_S, TURN_UNSET_RETRY_S, type TurnReply } from "../../shared/turn.ts";

export async function turnServers(keyId: string | undefined, token: string | undefined, takeTurn: () => Promise<void>): Promise<TurnReply> {
  if (!secretIsSet(keyId) || !secretIsSet(token)) return { iceServers: [], ttl: TURN_UNSET_RETRY_S };
  await takeTurn();
  let res: Response;
  try {
    res = await fetch(cloudflareIceUrl(keyId.trim()), {
      method: "POST",
      headers: { Authorization: `Bearer ${token.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TURN_TTL_S }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    console.error("Couldn't reach Cloudflare for TURN credentials", err);
    throw new HttpsError("unavailable", "The connection relay isn't answering. Try again in a minute.");
  }
  if (!res.ok) {
    // 401/403/404: the key id or token is wrong or was revoked. Logged for Ashton; devices go on without a relay.
    console.error(`Cloudflare TURN answered ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
    throw new HttpsError("unavailable", "The connection relay isn't available right now.");
  }
  const iceServers = cleanIceServers(await res.json().catch(() => null));
  return { iceServers, ttl: iceServers.length ? TURN_TTL_S : TURN_UNSET_RETRY_S };
}
