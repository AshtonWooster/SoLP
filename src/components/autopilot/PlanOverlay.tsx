// The autopilot's step drawn on the map (GM screen only): where the character will stand (a ghost
// token and a dashed path), an arrow to whom it aims at with the odds, and, for a Clash, the Page it
// answers in red. Reads what the panel points at (preview.ts); never takes a click.
import type { TableState } from "../../../shared/types.ts";
import { usePlanPreview } from "./preview.ts";

export function PlanOverlay({ table }: { table: TableState }) {
  const p = usePlanPreview();
  if (!p || !table.combat) return null;
  const me = table.tokens[p.tokenId];
  if (!me) return null;
  const { width, height } = table.map;
  const from = p.move ?? { x: me.x, y: me.y };
  const mid = (t: { x: number; y: number }) => ({ x: t.x + 0.5, y: t.y + 0.5 });
  const a = mid(from);
  const targets = p.targets.map((id) => table.tokens[id]).filter((t): t is NonNullable<typeof t> => !!t);
  const vFrom = p.versus ? table.tokens[p.versus.from] : undefined;
  const vTo = p.versus ? table.tokens[p.versus.to] : undefined;
  // Arrows stop short of the token's middle so their heads show.
  const short = (x1: number, y1: number, x2: number, y2: number, by = 0.42) => {
    const d = Math.hypot(x2 - x1, y2 - y1) || 1;
    return { x2: x2 - ((x2 - x1) / d) * by, y2: y2 - ((y2 - y1) / d) * by };
  };
  const label = p.label && targets[0] ? { x: (a.x + mid(targets[0]).x) / 2, y: (a.y + mid(targets[0]).y) / 2 } : undefined;
  return (
    <div className="plan-overlay" aria-hidden="true">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <defs>
          <marker id="plan-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L10 5L0 10z" className="plan-head" />
          </marker>
          <marker id="plan-head-threat" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L10 5L0 10z" className="plan-head threat" />
          </marker>
        </defs>
        {vFrom && vTo && (
          <line className="plan-line threat" x1={vFrom.x + 0.5} y1={vFrom.y + 0.5} {...(({ x2, y2 }) => ({ x2, y2 }))(short(vFrom.x + 0.5, vFrom.y + 0.5, vTo.x + 0.5, vTo.y + 0.5))} vectorEffect="non-scaling-stroke" markerEnd="url(#plan-head-threat)" />
        )}
        {p.move && (
          <>
            <line className="plan-line path" x1={me.x + 0.5} y1={me.y + 0.5} x2={a.x} y2={a.y} vectorEffect="non-scaling-stroke" />
            <circle className="plan-ghost" cx={a.x} cy={a.y} r={0.4} vectorEffect="non-scaling-stroke" />
          </>
        )}
        {targets.map((t) => {
          const m = mid(t);
          const e = short(a.x, a.y, m.x, m.y);
          return <line key={t.id} className={"plan-line" + (p.tone === "help" ? " help" : "")} x1={a.x} y1={a.y} x2={e.x2} y2={e.y2} vectorEffect="non-scaling-stroke" markerEnd="url(#plan-head)" />;
        })}
      </svg>
      {label && (
        <span className="plan-label" style={{ left: `${(label.x / width) * 100}%`, top: `${(label.y / height) * 100}%` }}>
          {p.label}
        </span>
      )}
    </div>
  );
}
