// The round summary card (shared/roundSummary.ts): when a combat round ends, a card sums it up on
// the GM screen, the board and phones. Worked out on each screen from the table it already has, so
// it costs nothing. People turn it off in Account settings ("Round summary").
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { rowMatters, stepRound, type RoundStart, type RoundSummary } from "../../shared/roundSummary.ts";
import type { TableState } from "../../shared/types.ts";
import { usePrefs } from "../prefs.ts";

/** Waits for the "Round 2" title card to finish first. */
const AFTER_TITLE_MS = 1400;
/** How long it stays on the board and phones (the GM closes theirs). */
const SHOWN_MS = 12_000;

export function RoundSummaryCard({ table, view }: { table: TableState | undefined; view: "gm" | "board" | "phone" }) {
  const { roundSummary } = usePrefs();
  const start = useRef<RoundStart | undefined>(undefined);
  const [shown, setShown] = useState<RoundSummary | null>(null);
  const [pending, setPending] = useState<RoundSummary | null>(null);
  useEffect(() => {
    const step = stepRound(start.current, table);
    start.current = step.start;
    if (step.ended) setPending(step.ended);
  }, [table]);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => (setShown(pending), setPending(null)), AFTER_TITLE_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  useEffect(() => {
    if (!shown || view === "gm") return;
    const timer = setTimeout(() => setShown(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown, view]);
  if (!roundSummary || !shown) return null;
  const loud = shown.rows.filter(rowMatters);
  const quiet = shown.rows.filter((r) => !rowMatters(r));
  return (
    <aside className={`round-summary rs-${view}`} aria-label={`Round ${shown.round} summary`} role="status">
      <header className="round-summary-head">
        <span className="round-summary-kicker">Round {shown.round}</span>
        <strong>How it went</strong>
        <button type="button" className="icon" aria-label="Close the round summary" onClick={() => setShown(null)}>
          <X aria-hidden="true" />
        </button>
      </header>
      {loud.length > 0 ? (
        <ul className="round-summary-rows">
          {loud.map((r) => (
            <li key={r.tokenId} className={`rs-row rs-${r.side}`}>
              <span className="rs-name">{r.name}</span>
              <span className="rs-chips">
                {r.dealt ? <span className="rs-chip dealt">dealt {r.dealt}</span> : null}
                {r.hpLost > 0 && <span className="rs-chip hp">−{r.hpLost} Health</span>}
                {r.hpGained > 0 && <span className="rs-chip heal">+{r.hpGained} Health</span>}
                {r.staggerLost > 0 && <span className="rs-chip stagger">−{r.staggerLost} Stagger</span>}
                {r.knockedOut ? (
                  <span className="rs-chip ko">Knocked Out</span>
                ) : r.staggered ? (
                  <span className="rs-chip warn">Staggered</span>
                ) : r.nearStagger ? (
                  <span className="rs-chip near">Close to Stagger</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">A quiet round: nobody was hurt.</p>
      )}
      {quiet.length > 0 && loud.length > 0 && <p className="muted small rs-quiet">Untouched: {quiet.map((r) => r.name).join(", ")}</p>}
    </aside>
  );
}
