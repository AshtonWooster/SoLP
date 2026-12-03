import { useEffect, useRef, useState } from "react";
import { usePrefs } from "../prefs.ts";

const SHOWN_FOR = 1300;

/**
 * "Round 2" across the screen for a moment when a new round starts. It never blocks clicks, and
 * players can turn it off in Account settings. A round seen on first load doesn't count.
 */
export function RoundCard({ round }: { round: number | undefined }) {
  const { roundCard } = usePrefs();
  const last = useRef(round);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = round;
    if (!roundCard || round === undefined || was === undefined || round <= was) return;
    setShown(round);
    const timer = setTimeout(() => setShown(null), SHOWN_FOR);
    return () => clearTimeout(timer);
  }, [round, roundCard]);
  if (shown === null) return null;
  return (
    <div className="round-card" aria-live="polite">
      <div className="round-card-band">
        <span className="round-card-kicker">Combat</span>
        <strong>Round {shown}</strong>
      </div>
    </div>
  );
}
