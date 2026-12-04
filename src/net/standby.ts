import { useEffect, useRef, useState } from "react";
import { doc, runTransaction } from "firebase/firestore";
import { newId } from "../../shared/id.ts";
import { claimSession, standbyArmed, standbySecondsLeft, type StandbyWatch } from "../../shared/standby.ts";
import type { SessionDoc } from "../../shared/types.ts";
import { db } from "../firebase.ts";
import type { GmTable } from "./hooks.ts";
import type { HostSeed } from "./host.ts";

/**
 * A joined GM screen standing by (Game setting "Standby GM screen", shared/standby.ts): counts down
 * once it loses the hosting screen, then claims hosting and hands back the seed to host with.
 * `onClaimed` gets the seed; the GM screen then starts hosting with it.
 */
export function useStandby(gameId: string, uid: string | undefined, on: boolean, gm: GmTable, onClaimed: (seed: HostSeed) => void) {
  const watch: StandbyWatch = { connected: gm.status === "connected", ...gm.joined };
  const armed = on && !!uid && standbyArmed(watch);
  const [now, setNow] = useState(() => Date.now());
  /** The host the GM said not to replace ("Don't"), until this screen reaches a host again. */
  const [held, setHeld] = useState<string>();
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ gm, onClaimed });
  latest.current = { gm, onClaimed };

  useEffect(() => {
    if (watch.connected) setHeld(undefined);
  }, [watch.connected]);

  const lost = watch.lastConnected;
  const live = armed && held !== lost;
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [live]);

  const left = live ? standbySecondsLeft(watch, now) : undefined;

  const claim = async () => {
    if (!uid || !lost || claiming) return;
    setClaiming(true);
    setError("");
    const mine: SessionDoc = { sessionId: newId(), hostUid: uid, startedAt: Date.now() };
    const ref = doc(db, "games", gameId, "session", "host");
    try {
      const won = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const next = claimSession(snap.data() as SessionDoc | undefined, lost, mine);
        if (next) tx.set(ref, next);
        return !!next;
      });
      const { gm: g, onClaimed: done } = latest.current;
      // Back in touch with a host meanwhile, or someone else took over: stay joined.
      if (!won || g.status === "connected") return;
      done({ sessionId: mine.sessionId, table: g.joined?.raw, notes: g.notes });
    } catch (err) {
      setError(`Couldn't take over: ${(err as Error).message}`);
    } finally {
      setClaiming(false);
    }
  };

  useEffect(() => {
    if (left === 0 && !claiming && !error) void claim();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left === 0]);

  return {
    /** Standing by: on, and joined to a host. */
    standing: on && watch.connected,
    /** Seconds before taking over, while counting down. */
    left,
    claiming,
    error,
    takeOverNow: () => void claim(),
    hold: () => setHeld(lost),
  };
}
