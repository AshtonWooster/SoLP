import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import type { SessionDoc } from "../../shared/types.ts";
import { db } from "../firebase.ts";

/**
 * Before a GM screen starts hosting: is the table already open on another GM screen? Opening it here
 * would move hosting and stop that one, so the GM is asked first. One read when the screen opens.
 * A screen that closed without saying so (a crashed tab) leaves its note behind, so the question
 * says "may be"; answering it once is all that costs.
 */
export function useTakeoverCheck(gameId: string, isGm: boolean) {
  const [state, setState] = useState<{ status: "checking" | "ask" | "go"; since?: number }>({ status: "checking" });
  useEffect(() => {
    if (!isGm) return;
    let live = true;
    getDoc(doc(db, "games", gameId, "session", "host"))
      .then((snap) => {
        if (!live) return;
        const s = snap.data() as SessionDoc | undefined;
        // This same tab hosted it last (a reload): carry on without asking.
        setState(s && s.sessionId !== hostedHere(gameId) ? { status: "ask", since: s.startedAt } : { status: "go" });
      })
      .catch(() => live && setState({ status: "go" }));
    return () => {
      live = false;
    };
  }, [gameId, isGm]);
  return { ...state, takeOver: () => setState({ status: "go" }) };
}

const key = (gameId: string) => `solp.hosted.${gameId}`;

/** This tab is hosting the game under this session id. */
export function rememberHosted(gameId: string, sessionId: string) {
  try {
    sessionStorage.setItem(key(gameId), sessionId);
  } catch {
    // Private windows may refuse; the GM just gets asked after a reload.
  }
}

function hostedHere(gameId: string): string | null {
  try {
    return sessionStorage.getItem(key(gameId));
  } catch {
    return null;
  }
}
