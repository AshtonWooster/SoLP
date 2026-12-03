import type { PlayerName } from "../library/LibraryParts.tsx";

/**
 * Who a quest's or encounter's reward goes to, and how: everyone or the players picked, and either
 * the whole reward for each of them or one loot pile they split (shared/loot.ts).
 */
export function RewardTargets({
  players,
  to,
  setTo,
  pile,
  setPile,
}: {
  players: PlayerName[];
  /** Empty: every player. */
  to: string[];
  setTo: (to: string[]) => void;
  pile: boolean;
  setPile: (pile: boolean) => void;
}) {
  return (
    <div className="reward-targets">
      <div className="row wrap">
        <span className="muted small">Give to</span>
        <button type="button" className={"chip" + (!to.length ? " active" : "")} aria-pressed={!to.length} onClick={() => setTo([])}>
          Everyone
        </button>
        {players.map((p) => (
          <button
            key={p.uid}
            type="button"
            className={"chip" + (to.includes(p.uid) ? " active" : "")}
            aria-pressed={to.includes(p.uid)}
            onClick={() => setTo(to.includes(p.uid) ? to.filter((u) => u !== p.uid) : [...to, p.uid])}
          >
            {p.name}
          </button>
        ))}
      </div>
      <div className="row wrap" role="radiogroup" aria-label="How the reward is shared">
        <span className="muted small">Share as</span>
        <button type="button" role="radio" aria-checked={!pile} className={"chip" + (!pile ? " active" : "")} onClick={() => setPile(false)}>
          The whole reward each
        </button>
        <button type="button" role="radio" aria-checked={pile} className={"chip" + (pile ? " active" : "")} onClick={() => setPile(true)}>
          One loot pile to split
        </button>
      </div>
      <p className="muted small">
        {pile
          ? "The players pick what they want from the pile, one item at a time; Ahn is split evenly. Who took what goes in the log."
          : "Each player gets everything, in a popup."}
      </p>
    </div>
  );
}
