// The GM screen's bar for several tokens picked together (shift-click): one change to all of them,
// sent as one table action so a single Undo takes it back (shared/groupActions.ts).
import { Eye, EyeOff, Heart, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { isLive } from "../../shared/effects.ts";
import type { GroupOp } from "../../shared/groupActions.ts";
import type { TableAction, TableState, Token } from "../../shared/types.ts";
import { TeamPicker } from "./TeamsMenu.tsx";
import { effectText } from "./effects/EffectBuilder.tsx";
import { useEffectLibrary } from "./effects/library.tsx";
import { ConfirmButton } from "./ConfirmButton.tsx";

export function GroupBar({ tokens, act, onClear, table }: { tokens: Token[]; act: (a: TableAction) => boolean; onClear: () => void; table?: TableState }) {
  const { id = "" } = useParams();
  const library = useEffectLibrary(id, true);
  const statuses = Object.entries(library).filter(([, d]) => d.kind === "status" && isLive(d));
  const [amount, setAmount] = useState(5);
  const [statusId, setStatusId] = useState("");
  const [stacks, setStacks] = useState(1);
  const ids = tokens.map((t) => t.id);
  const run = (op: GroupOp) => act({ type: "groupAct", tokenIds: ids, op });
  const n = (v: string, lo: number) => Math.max(lo, Math.min(999, Math.round(Number(v) || lo)));
  const allHidden = tokens.every((t) => t.hidden);
  const def = library[statusId];
  return (
    <section className="group-bar panel" aria-label={`${tokens.length} tokens picked`}>
      <div className="row-between">
        <span className="group-bar-title">
          {tokens.length} tokens picked <span className="muted small">· shift-click to add or drop one</span>
        </span>
        <button type="button" className="icon" aria-label="Clear the picked tokens" onClick={onClear}>
          <X aria-hidden="true" />
        </button>
      </div>
      <p className="muted small group-bar-names">{tokens.map((t) => t.name).join(", ")}</p>
      <div className="row wrap group-bar-row">
        <input type="number" min={1} max={999} value={amount} aria-label="Amount" onChange={(e) => setAmount(n(e.target.value, 1))} />
        <button type="button" className="small" onClick={() => run({ kind: "damage", hp: amount })}>
          −Health
        </button>
        <button type="button" className="small" onClick={() => run({ kind: "damage", stagger: amount })}>
          −Stagger
        </button>
        <button type="button" className="small" onClick={() => run({ kind: "heal", hp: amount })} title="Heal Health, up to each one's maximum">
          <Heart aria-hidden="true" /> Heal
        </button>
      </div>
      <div className="row wrap group-bar-row">
        <select aria-label="Status to give" value={statusId} onChange={(e) => setStatusId(e.target.value)}>
          <option value="">Give a status…</option>
          {statuses.map(([key, d]) => (
            <option key={key} value={key}>
              {d.name}
            </option>
          ))}
        </select>
        <input type="number" min={1} max={99} value={stacks} aria-label="Stacks" onChange={(e) => setStacks(n(e.target.value, 1))} />
        <button
          type="button"
          className="small primary"
          disabled={!def}
          onClick={() => def && run({ kind: "status", defId: statusId, name: def.name, description: effectText(def, library), count: stacks })}
        >
          Give all {tokens.length}
        </button>
      </div>
      <div className="row wrap group-bar-row">
        <button type="button" className="small" onClick={() => run({ kind: "hide", hidden: !allHidden })} title="Players' characters and anyone in the turn order stay shown">
          {allHidden ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />} {allHidden ? "Show" : "Hide"}
        </button>
        <ConfirmButton className="small" onConfirm={() => run({ kind: "remove" }) && onClear()} confirmLabel={`Remove ${tokens.length}?`}>
          <Trash2 aria-hidden="true" /> Remove
        </ConfirmButton>
        <span className="muted small">One change, so one Undo.</span>
      </div>
      {table && (
        <div className="row wrap group-bar-row">
          <TeamPicker table={table} tokens={tokens} act={act} label="Put them on team" />
        </div>
      )}
    </section>
  );
}
