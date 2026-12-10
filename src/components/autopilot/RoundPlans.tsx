// Enemy plans for the round (Game setting "Enemy autopilot", GM only): what each of the GM's
// characters still to act this round means to do, in turn order, planned together so they share
// out the hits (no overkill), and what that leaves each of the other side's characters with. Team
// tactics for the fight sit here too. Worked out in the autopilot's Web Worker; nothing is sent.
import { useEffect, useRef, useState } from "react";
import { BEHAVIOR_PRESETS, type Behavior, type PlanStep, type RoundPlan } from "../../../shared/autopilot.ts";
import { percent } from "../../../shared/clashOdds.ts";
import { TEAM_TACTICS, type TableAction, type TableState, type TeamTactics, type Token } from "../../../shared/types.ts";
import { PresetMenu } from "../Autopilot.tsx";

/** One step in a few words: "Lunge → Dante", "Shield Parry ↔ Mira's Crush". */
function stepText(s: PlanStep, table: TableState): string | undefined {
  const c = table.combat!;
  const name = (id: string) => table.tokens[id]?.name ?? "someone";
  switch (s.kind) {
    case "move":
      return "moves";
    case "item":
      return `uses ${s.name}`;
    case "recover":
      return `${s.how === "panic" ? "calms" : "revives"} ${name(s.tokenId)}`;
    case "switch":
      return "wants to run";
    case "slot": {
      const page = c.pages[s.pageId]?.name || "a Page";
      const theirs = s.versus ? c.slots.find((x) => x.id === s.versus) : undefined;
      if (theirs) return `${page} ↔ ${name(theirs.ownerId)}'s ${c.pages[theirs.pageId]?.name || "Page"}`;
      return `${page} → ${s.targets.map(name).join(", ")}`;
    }
    default:
      return undefined;
  }
}

export function RoundPlans({ table, act, behaviorOf, templateBehaviorOf, plan }: {
  table: TableState;
  act: (a: TableAction) => boolean;
  behaviorOf: (t: Token) => Behavior | undefined;
  templateBehaviorOf: (t: Token) => Behavior | undefined;
  plan: () => Promise<RoundPlan | undefined>;
}) {
  const c = table.combat!;
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem("solp.roundPlans") !== "0";
    } catch {
      return true;
    }
  });
  const [result, setResult] = useState<{ key: string; plan?: RoundPlan } | null>(null);
  const ask = useRef(0);
  const key = [
    c.round,
    c.turn,
    c.phase === "actions",
    c.slots.map((s) => s.id).join(","),
    Object.values(table.tokens).map((t) => `${t.id}:${t.x},${t.y}:${t.resources.hp}:${t.status?.knockedOut ? 1 : 0}:${JSON.stringify(t.behavior ?? null)}`).join(","),
    c.teamTactics ?? "",
  ].join("|");
  useEffect(() => {
    if (!open) return;
    const id = ++ask.current;
    const t = setTimeout(() => {
      plan()
        .then((p) => id === ask.current && setResult({ key, plan: p }))
        .catch(() => id === ask.current && setResult({ key, plan: undefined }));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, open]);

  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem("solp.roundPlans", open ? "0" : "1");
    } catch {
      /* private mode */
    }
  };
  const p = result?.plan;
  const activeId = c.order[c.turn]?.tokenId;
  return (
    <section className="round-plans" aria-label="Enemy plans this round">
      <header className="row-between">
        <button type="button" className="link round-plans-toggle" aria-expanded={open} onClick={toggle}>
          <strong>Round {c.round}: enemy plans</strong> <span className="chip static">GM only</span>
        </button>
        {open && (
          <label className="inline small">
            Team tactics
            <select aria-label="Team tactics" value={c.teamTactics ?? ""} onChange={(e) => act({ type: "teamTactics", tactics: (e.target.value || null) as TeamTactics | null })}>
              <option value="">Each on its own</option>
              {TEAM_TACTICS.map((t) => (
                <option key={t.value} value={t.value} title={t.hint}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {open &&
        (!p ? (
          <p className="muted small" role="status">{result?.key === key ? "Nobody of yours left to act this round." : "Planning…"}</p>
        ) : (
          <>
            {p.entries.length === 0 && <p className="muted small">Nobody of yours left to act this round.</p>}
            <div className="round-plans-cards">
              {p.entries.map((e) => {
                const t = table.tokens[e.tokenId];
                if (!t) return null;
                const lines = e.steps.map((s) => stepText(s, table)).filter((x): x is string => !!x);
                return (
                  <div key={e.tokenId} className={"round-plan-card" + (e.tokenId === activeId ? " now" : "")}>
                    <div className="row-between">
                      <span className="row">
                        <span className="swatch" style={{ background: t.color }} />
                        <strong className="small">{t.name}</strong>
                      </span>
                      <PresetMenu token={t} behavior={behaviorOf(t)} templateBehavior={templateBehaviorOf(t)} preset={e.preset} act={act} />
                    </div>
                    <span className="small">{lines.length ? lines.join(" · ") : "Nothing worth doing"}</span>
                    {e.tokenId === activeId && <span className="chip static ap-chip good">Up now</span>}
                  </div>
                );
              })}
            </div>
            {Object.keys(p.health).length > 0 && (
              <div className="round-plans-health">
                {Object.entries(p.health).map(([id, h]) => {
                  const t = table.tokens[id];
                  if (!t) return null;
                  return (
                    <div key={id} className="round-plan-hp">
                      <div className="row-between small">
                        <span>{t.name}</span>
                        <span className="muted">
                          {percent(h.now)} now → {h.ko >= 0.15 ? <b className="danger-text">Knocked Out {percent(h.ko)}</b> : `about ${percent(h.after)}`}
                        </span>
                      </div>
                      <div className="round-plan-bar" role="img" aria-label={`${t.name}: ${percent(h.now)} Health now, about ${percent(h.after)} after`}>
                        <i style={{ width: `${h.after * 100}%` }} />
                        <i className="loss" style={{ left: `${h.after * 100}%`, width: `${Math.max(0, h.now - h.after) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="muted small">Planned together, so they share out the hits. Players act in between, so this is a guide: each turn is planned again when it comes.</p>
          </>
        ))}
    </section>
  );
}

export const presetLabel = (v: string | undefined) => BEHAVIOR_PRESETS.find((p) => p.value === v)?.label ?? "Balanced";
