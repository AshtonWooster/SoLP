import { useState, type FormEvent } from "react";
import { parseDice, rollDice } from "../../../shared/dice.ts";
import { STORY_DIE } from "../../../shared/ruleset.ts";
import type { TableAction } from "../../../shared/types.ts";

/** A roll in the GM's dice history. Hidden ones live only in this tab. */
export interface GmRollEntry {
  id: number;
  text: string;
  hidden: boolean;
  label?: string;
}

const QUICK = [`d${STORY_DIE}`, "d6", "2d6", "d4", "d8", "d10", "d100"];

/**
 * The GM's dice (usability 9C): any dice, e.g. 2d6+1. "Roll for everyone" puts it in the table log;
 * "Roll hidden" stays on this screen, for rolls players shouldn't see.
 */
export function GmDiceMenu({
  act,
  history,
  addHistory,
}: {
  act: (action: TableAction) => boolean;
  history: GmRollEntry[];
  addHistory: (e: Omit<GmRollEntry, "id">) => void;
}) {
  const [expr, setExpr] = useState(`d${STORY_DIE}`);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const roll = (hidden: boolean, e?: FormEvent) => {
    e?.preventDefault();
    const terms = parseDice(expr);
    if (!terms) return setError("Try something like 2d6+1 or d20.");
    setError("");
    if (hidden) {
      addHistory({ text: rollDice(terms).text, hidden: true, label: label.trim() || undefined });
      return;
    }
    // The log line is the record; the history notes it was shown.
    if (act({ type: "gmRoll", expr, label: label.trim() || undefined })) addHistory({ text: "", hidden: false, label: label.trim() || undefined });
  };
  return (
    <form className="gm-dice stack" onSubmit={(e) => roll(false, e)}>
      <div className="row wrap gm-dice-quick" role="group" aria-label="Quick dice">
        {QUICK.map((q) => (
          <button type="button" key={q} className={"chip" + (expr === q ? " active" : "")} onClick={() => setExpr(q)}>
            {q}
          </button>
        ))}
      </div>
      <label className="stack">
        <span className="small muted">Dice</span>
        <input value={expr} onChange={(e) => setExpr(e.target.value)} placeholder="2d6+1" maxLength={60} aria-invalid={!!error} />
      </label>
      <label className="stack">
        <span className="small muted">What for (optional)</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Ambush check" maxLength={60} />
      </label>
      {error && <p className="error small">{error}</p>}
      <div className="row wrap">
        <button className="go">Roll for everyone</button>
        <button type="button" onClick={() => roll(true)}>
          Roll hidden
        </button>
      </div>
      <p className="muted small">Rolls for everyone go in the table log. Hidden rolls show only here.</p>
      {history.some((h) => h.hidden) && (
        <ol className="gm-dice-history plain" aria-label="Your hidden rolls">
          {history
            .filter((h) => h.hidden)
            .slice(-8)
            .reverse()
            .map((h) => (
              <li key={h.id}>
                <span className="chip static">only you</span> {h.label && <strong>{h.label}: </strong>}
                {h.text}
              </li>
            ))}
        </ol>
      )}
    </form>
  );
}

/** A GM character's hidden Story Roll: 1d20 plus the bonus, seen only on the GM's screen. */
export function hiddenStoryRoll(bonus: number, roll = () => rollDice([{ sign: 1, count: 1, sides: STORY_DIE, value: 0 }]).total): { roll: number; total: number } {
  const r = roll();
  return { roll: r, total: r + bonus };
}
