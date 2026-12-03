import { useState } from "react";
import type { InventoryItem } from "../../../shared/character.ts";
import { Overlay } from "../player/Overlay.tsx";

/**
 * Gives an item from the player's inventory to another player at the table (shared/transfers.ts).
 * The trade goes in the log; with "Approve item trades" on, it waits for the GM first.
 */
export function GiveItem({
  item,
  players,
  needsApproval,
  onGive,
  onClose,
}: {
  item: InventoryItem;
  /** The other players, with their character names. */
  players: { uid: string; name: string }[];
  needsApproval: boolean;
  /** Sends the trade; true once the host took it. */
  onGive: (to: string, count: number) => Promise<boolean>;
  onClose: () => void;
}) {
  const [to, setTo] = useState(players[0]?.uid ?? "");
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const name = item.name || "this item";
  return (
    <Overlay title={`Give ${name}`} onClose={onClose}>
      {players.length === 0 ? (
        <p className="small">There's nobody else in the game to give it to yet.</p>
      ) : (
        <div className="give-item">
          <div className="row wrap" role="radiogroup" aria-label="Give to">
            <span className="muted small">To</span>
            {players.map((p) => (
              <button key={p.uid} type="button" role="radio" aria-checked={to === p.uid} className={"chip" + (to === p.uid ? " active" : "")} onClick={() => setTo(p.uid)}>
                {p.name}
              </button>
            ))}
          </div>
          {item.count > 1 && (
            <label className="row">
              <span className="muted small">How many (of {item.count})</span>
              <input type="number" min={1} max={item.count} value={count} onChange={(e) => setCount(Math.max(1, Math.min(item.count, Math.round(Number(e.target.value) || 1))))} />
            </label>
          )}
          <p className="muted small">{needsApproval ? "Your GM approves trades first: it stays with you until they do." : "It moves right away, and the trade goes in the log."}</p>
          <div className="row">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="big-button"
              disabled={!to || busy}
              onClick={async () => {
                setBusy(true);
                if (await onGive(to, count)) onClose();
                else setBusy(false);
              }}
            >
              {needsApproval ? "Ask the GM" : `Give ${count > 1 ? `${count} ` : ""}${name}`}
            </button>
          </div>
        </div>
      )}
    </Overlay>
  );
}
