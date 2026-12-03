// A player's random tables on their phone (Game setting "Players can roll on shared tables"): the
// tables the GM shares with them and lets players roll on. The host rolls (src/net/host.ts), and
// the roll goes in the log for everyone.
import { Dices } from "lucide-react";
import { useState } from "react";
import { cleanRollTable } from "../../../shared/randomTables.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { usePlayerLibrary } from "./LibraryParts.tsx";
import { RollTableView } from "./RollTableParts.tsx";
import { InlineLoader } from "../feedback/Loader.tsx";

export function PlayerTables({ gameId, uid, table, act }: { gameId: string; uid?: string; table: TableState; act: (a: TableAction) => Promise<boolean> }) {
  const lib = usePlayerLibrary(gameId, uid, true);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  if (lib.error) return <p className="error">{lib.error}</p>;
  if (!lib.entries) return <InlineLoader />;
  const tables = Object.entries(lib.entries)
    .filter(([, e]) => e.kind === "table" && cleanRollTable(e.rolls).playersRoll)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  // The latest roll, if it was this player's.
  const last = table.tableRoll?.uid === uid ? table.tableRoll : undefined;
  return (
    <div className="player-tables">
      {last && (
        <div className="rt-result" role="status">
          <p className="rt-result-head"><Dices aria-hidden="true" /> {last.lines[0]}</p>
          {last.lines.slice(1).map((l, i) => (
            <p key={i} className="muted small">
              {l}
            </p>
          ))}
        </div>
      )}
      {!tables.length && <p className="muted">Your GM hasn't shared a table you can roll on yet.</p>}
      <ul className="plain player-table-list">
        {tables.map(([eid, e]) => (
          <li key={eid}>
            <div className="row-between">
              <button type="button" className="link" aria-expanded={open === eid} onClick={() => setOpen(open === eid ? null : eid)}>
                <Dices aria-hidden="true" /> {e.name}
              </button>
              <button
                type="button"
                className="go"
                disabled={!!busy}
                onClick={() => {
                  setBusy(eid);
                  void act({ type: "rollTable", entryId: eid }).finally(() => setBusy(""));
                }}
              >
                {busy === eid ? "Rolling…" : "Roll"}
              </button>
            </div>
            {open === eid && <RollTableView entry={e} entries={lib.entries} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
