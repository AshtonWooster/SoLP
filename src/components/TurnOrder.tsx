import { teamColor } from "./TeamsMenu.tsx";
import { useFlip } from "../motion/useFlip.ts";
import { useSortable } from "./drag.ts";
import { withheld } from "../../shared/secrets.ts";
import type { TableState } from "../../shared/types.ts";
import { RollingSpeed } from "./SpeedRollFx.tsx";
import type { SpeedStep } from "./speedRoll.ts";

/** The turn order, highest Speed first, with whoever's turn it is highlighted. */
export function TurnOrder({
  table,
  controls,
  onMove,
  speed,
}: {
  table: TableState;
  /** GM-only buttons shown on each row. */
  controls?: (tokenId: string, index: number) => React.ReactNode;
  /** With this, the GM drags rows to reorder them. */
  onMove?: (tokenId: string, to: number) => void;
  /** A Speed roll playing now: the order waits for everyone's dice, or one newcomer's Speed tumbles. */
  speed?: SpeedStep | null;
}) {
  const order = table.combat?.order ?? [];
  // Only rows with a token on the table are shown; a drop's index is turned back into the full order's.
  const shown = order.map((e) => e.tokenId).filter((id) => table.tokens[id]);
  // The GM drags rows with a mouse or finger: the row lifts, the others make room.
  const { rowProps, rows, dragging } = useSortable(
    shown,
    onMove && ((id, to) => onMove(id, order.findIndex((e) => e.tokenId === shown[to]))),
  );
  // Rows slide to their new places when the order changes.
  useFlip(rows, 280);
  const c = table.combat;
  if (!c) return null;
  const rolling = speed?.stage === "roll";
  if (rolling && speed.whole) return <p className="turn-order rolling-speed muted">Rolling Speed…</p>;
  // The order deals itself out once everyone's dice land.
  const dealt = speed?.stage === "settle" && speed.whole;
  return (
    <ol className={"turn-order" + (dealt ? " dealt" : "") + (dragging ? " sorting" : "")}>
      {c.order.map((entry, i) => {
        const t = table.tokens[entry.tokenId];
        if (!t) return null;
        // The GM's screen (with controls) shows every team; players' screens only the shared ones.
        const team = teamColor(table, t, !!controls);
        return (
          <li
            key={entry.tokenId}
            {...rowProps(entry.tokenId)}
            className={(i === c.turn ? "current " : "") + t.side + (onMove ? " draggable" : "") + (team ? " has-team" : "")}
            style={{ ...(dealt ? { animationDelay: `${i * 90}ms` } : {}), ...(team ? ({ "--team": team } as React.CSSProperties) : {}), ...rowProps(entry.tokenId).style }}
            title={onMove ? "Drag to change the order" : undefined}
          >
            <span className="swatch" style={{ background: t.color }} />
            <span className="turn-name">{t.name}</span>
            {t.status?.knockedOut ? <span className="badge-soft">KO</span> : t.status?.staggered && <span className="badge-soft stagger-badge">Staggered</span>}
            <span className="turn-speed" title={withheld(t, "justice") ? "Speed" : `Rolled ${entry.roll}, +${entry.bonus} Justice`}>
              {rolling && speed.entries.some((x) => x.tokenId === entry.tokenId) ? <RollingSpeed entry={entry} /> : entry.speed}
            </span>
            {controls?.(entry.tokenId, i)}
          </li>
        );
      })}
    </ol>
  );
}
