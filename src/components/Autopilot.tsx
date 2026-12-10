// The Enemy autopilot in a GM character's turn popup (Game setting "Enemy autopilot"): the suggested
// turn from shared/autopilot.ts as a list of steps. The GM plays each one with a click, skips it, or
// changes its Page, target or how it lands first. Nothing plays by itself.
import { useEffect, useMemo, useState } from "react";
import type { Page } from "../../shared/character.ts";
import { BEHAVIOR_PRESETS, stepActions, type Behavior, type PlannedSlot, type PlanStep, type TurnPlan } from "../../shared/autopilot.ts";
import { pageOdds, percent } from "../../shared/clashOdds.ts";
import { clashableDice, egoLocked, threatDice, unopposedDice, validTargets, weaponDown } from "../../shared/engine.ts";
import { isMassAttack } from "../../shared/ruleset.ts";
import type { PageSource, TableAction, TableState, Token } from "../../shared/types.ts";

interface Props {
  table: TableState;
  token: Token;
  behavior: Behavior | undefined;
  /** Works out the plan; missing on a GM screen that joined the table instead of hosting it. */
  plan?: (opts: { skipDice: number[]; noMove: boolean }) => TurnPlan | undefined;
  act: (a: TableAction) => boolean;
}

/** What the plan depends on: when any of it changes, the rest of the turn is planned again. */
function planKey(table: TableState, token: Token, skip: number[], noMove: boolean): string {
  const c = table.combat!;
  const hand = (c.decks[token.id]?.hand ?? []).map((x) => x.id).join(",");
  const slots = c.slots.map((s) => `${s.id}:${s.clashWith ?? ""}`).join(",");
  const hp = Object.values(table.tokens).map((t) => `${t.id}:${t.x},${t.y}:${t.resources.hp}:${t.resources.stagger}`).join(",");
  return [c.round, c.turn, c.phase, token.id, token.resources.light, c.movementLeft, hand, slots, hp, skip.join(","), noMove].join("|");
}

/** The cards this character could play now, one per Page and pile. */
function playableCards(table: TableState, token: Token): { source: PageSource; cardId: string; page: Page }[] {
  const c = table.combat!;
  const deck = c.decks[token.id];
  if (!deck) return [];
  const out: { source: PageSource; cardId: string; page: Page }[] = [];
  const seen = new Set<string>();
  const piles: [PageSource, typeof deck.hand][] = [["hand", deck.hand], ["aux", deck.aux], ...(egoLocked(c, token.id) ? [] : ([["ego", deck.ego ?? []]] as [PageSource, typeof deck.hand][]))];
  for (const [source, cards] of piles) {
    for (const card of cards) {
      const page = c.pages[card.pageId];
      if (!page || seen.has(`${source}:${page.id}`) || weaponDown(c, token.id, page)) continue;
      seen.add(`${source}:${page.id}`);
      out.push({ source, cardId: card.id, page });
    }
  }
  return out;
}

/** The ways a single-target Page can land on `targetId`: Clash a die's Page, or go Unopposed onto a die. */
function landings(table: TableState, token: Token, targetId: string): { value: string; label: string; targetDie: number; unopposed?: boolean; versus?: Page }[] {
  const c = table.combat!;
  const held = (d: number) => c.slots.find((s) => s.ownerId === targetId && s.die === d && !s.clashWith && c.pages[s.pageId]?.type !== "instant");
  const threats = threatDice(table, token, targetId);
  const out: { value: string; label: string; targetDie: number; unopposed?: boolean; versus?: Page }[] = [];
  for (const d of clashableDice(table, token, targetId)) {
    const p = c.pages[held(d)!.pageId];
    out.push({ value: `c${d}`, label: `Clash ${p?.name || "their Page"} (die ${d + 1})${threats.includes(d) ? ", aimed at it" : ""}`, targetDie: d, versus: p });
  }
  const dice = Math.max(1, c.order.find((x) => x.tokenId === targetId)?.dice ?? 0);
  const open = unopposedDice(table, token, targetId);
  // The GM's own characters may go Unopposed onto any die.
  for (let d = 0; d < dice; d++) {
    const label = held(d) ? `Unopposed onto die ${d + 1} (holds ${c.pages[held(d)!.pageId]?.name || "a Page"})` : `Unopposed onto die ${d + 1}`;
    if (open.includes(d) || held(d)) out.push({ value: `u${d}`, label, targetDie: d, unopposed: true });
  }
  if (!out.length) out.push({ value: "c0", label: "Attack die 1", targetDie: 0 });
  return out;
}

function SlotEditor({ table, token, step, onChange }: { table: TableState; token: Token; step: PlannedSlot; onChange: (s: PlannedSlot) => void }) {
  const c = table.combat!;
  const cards = playableCards(table, token);
  const page = c.pages[step.pageId];
  const mass = !!page && isMassAttack(page.type);
  const targets = page ? validTargets(table, token, page) : [];
  const ways = page && !mass && page.type !== "instant" && step.targets[0] ? landings(table, token, step.targets[0]) : [];
  const way = ways.find((w) => w.targetDie === step.targetDie && !!w.unopposed === !!step.unopposed) ?? ways[0];
  const edited = (patch: Partial<PlannedSlot>) => onChange({ ...step, ...patch, reason: "Changed by you.", score: 0 });
  const pickPage = (key: string) => {
    const card = cards.find((x) => `${x.source}:${x.cardId}` === key);
    if (!card) return;
    const ts = validTargets(table, token, card.page);
    const keep = step.targets.filter((id) => ts.some((t) => t.id === id));
    const first = keep[0] ?? ts.find((t) => t.side !== token.side)?.id ?? ts[0]?.id;
    edited({ source: card.source, cardId: card.cardId, pageId: card.page.id, targets: isMassAttack(card.page.type) ? (keep.length ? keep : first ? [first] : []) : first ? [first] : [], targetDie: undefined, unopposed: undefined });
  };
  const pickTarget = (id: string) => {
    if (mass) {
      const next = step.targets.includes(id) ? step.targets.filter((x) => x !== id) : [...step.targets, id];
      return edited({ targets: next });
    }
    const w = page && page.type !== "instant" ? landings(table, token, id)[0] : undefined;
    edited({ targets: [id], targetDie: w?.targetDie, unopposed: w?.unopposed });
  };
  const odds = way?.versus && page ? pageOdds(page, way.versus).filter((x) => !!x) : [];
  return (
    <div className="ap-edit">
      <label className="ap-field">
        <span className="muted small">Page</span>
        <select aria-label={`Page for Speed Die ${step.die + 1}`} value={`${step.source}:${step.cardId}`} onChange={(e) => pickPage(e.target.value)}>
          {cards.map((x) => (
            <option key={`${x.source}:${x.cardId}`} value={`${x.source}:${x.cardId}`} disabled={x.page.cost > token.resources.light}>
              {x.page.name || "Page"} ({x.page.cost} Light){x.source === "aux" ? ", Auxiliary" : x.source === "ego" ? ", E.G.O." : ""}
            </option>
          ))}
        </select>
      </label>
      {mass ? (
        <fieldset className="ap-field ap-mass">
          <legend className="muted small">Targets</legend>
          {targets.filter((t) => t.id !== token.id).map((t) => (
            <label key={t.id} className="inline small">
              <input type="checkbox" checked={step.targets.includes(t.id)} onChange={() => pickTarget(t.id)} /> {t.name}
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="ap-field">
          <span className="muted small">Target</span>
          <select aria-label={`Target for Speed Die ${step.die + 1}`} value={step.targets[0] ?? ""} onChange={(e) => pickTarget(e.target.value)}>
            {!targets.some((t) => t.id === step.targets[0]) && <option value={step.targets[0] ?? ""}>{table.tokens[step.targets[0]]?.name ?? "Pick a target"} (out of reach)</option>}
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {ways.length > 0 && (
        <label className="ap-field">
          <span className="muted small">How</span>
          <select aria-label={`How Speed Die ${step.die + 1} lands`} value={way?.value} onChange={(e) => {
            const w = ways.find((x) => x.value === e.target.value);
            if (w) edited({ targetDie: w.targetDie, unopposed: w.unopposed });
          }}>
            {ways.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {odds.length > 0 && <span className="muted small">Wins {percent(odds.reduce((a, x) => a + x!.win, 0) / odds.length)} of dice on average, from the dice.</span>}
    </div>
  );
}

/** One step of the plan with its buttons. */
function StepRow({ n, step, next, table, token, onDo, onSkip, onChange, alternatives, onNextIdea }: {
  n: number;
  step: PlanStep;
  next: boolean;
  table: TableState;
  token: Token;
  onDo: () => void;
  onSkip?: () => void;
  onChange?: (s: PlannedSlot) => void;
  alternatives?: number;
  onNextIdea?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const c = table.combat!;
  const title = step.kind === "move" ? `Move ${Math.max(Math.abs(step.x - token.x), Math.abs(step.y - token.y))} tiles` : step.kind === "end" ? "End turn" : `Speed Die ${step.die + 1}: ${c.pages[step.pageId]?.name || "Page"}`;
  return (
    <li className={"ap-step" + (next ? " next" : "")}>
      <div className="ap-step-head">
        <span className="ap-n" aria-hidden="true">{n}</span>
        <strong>{title}</strong>
      </div>
      <p className="small ap-reason">{step.reason}</p>
      {editing && step.kind === "slot" && onChange && <SlotEditor table={table} token={token} step={step} onChange={onChange} />}
      <div className="row wrap ap-actions">
        <button type="button" className={next ? "primary small" : "small"} onClick={onDo}>
          {step.kind === "end" ? "End turn" : "Do it"}
        </button>
        {step.kind === "slot" && onChange && (
          <button type="button" className="small" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? "Done changing" : "Change"}
          </button>
        )}
        {!!alternatives && onNextIdea && (
          <button type="button" className="small" onClick={onNextIdea} title="The next best idea for this Speed Die">
            Next idea
          </button>
        )}
        {onSkip && (
          <button type="button" className="small link" onClick={onSkip}>
            Skip
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * The suggested turn, step by step. A step played or skipped drops off and the rest of the turn is
 * planned again from the table as it now stands, so the GM's own moves in the panel below count too.
 */
export function Autopilot({ table, token, behavior, plan, act }: Props) {
  const [skipDice, setSkipDice] = useState<number[]>([]);
  const [noMove, setNoMove] = useState(false);
  const [overrides, setOverrides] = useState<Record<number, PlannedSlot>>({});
  const [ideas, setIdeas] = useState<Record<number, number>>({});
  const [result, setResult] = useState<{ key: string; plan?: TurnPlan } | null>(null);
  const turnKey = `${table.combat!.round}:${table.combat!.turn}:${token.id}`;
  const key = `${planKey(table, token, skipDice, noMove)}|${JSON.stringify(behavior ?? {})}`;
  const preset = BEHAVIOR_PRESETS.find((p) => p.value === (behavior?.preset ?? "balanced"))!;

  // A new turn starts clean.
  useEffect(() => {
    setSkipDice([]);
    setNoMove(false);
  }, [turnKey]);
  // Anything the plan depends on changed: changes and ideas start over, and it's planned again, just after this paint.
  useEffect(() => {
    setOverrides({});
    setIdeas({});
    if (!plan) return;
    const id = setTimeout(() => setResult({ key, plan: plan({ skipDice, noMove }) }), 30);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const steps = useMemo(() => {
    const base = result?.key === key ? (result.plan?.steps ?? []) : [];
    return base.map((s) => {
      if (s.kind !== "slot") return s;
      if (overrides[s.die]) return overrides[s.die];
      const i = ideas[s.die] ?? 0;
      const alts = result?.plan?.alternatives[s.die] ?? [];
      return i > 0 && alts[i - 1] ? alts[i - 1] : s;
    });
  }, [result, key, overrides, ideas]);

  if (!plan) return <p className="muted small autopilot">The autopilot works on the GM screen that hosts the table.</p>;
  if (table.combat!.phase !== "actions") return null;
  const thinking = result?.key !== key;
  const doStep = (step: PlanStep) => {
    const actions = stepActions(step);
    for (const [i, a] of actions.entries()) {
      if (!act(a)) {
        // A Page aimed but not slotted: put it back down.
        if (i > 0) act({ type: "clearAim" });
        return;
      }
    }
  };
  return (
    <section className="autopilot" aria-label="Autopilot" aria-busy={thinking}>
      <header className="row-between">
        <strong>Autopilot</strong>
        <span className="chip static" title={preset.hint}>
          {preset.label}
        </span>
      </header>
      {thinking ? (
        <p className="muted small">Thinking…</p>
      ) : (
        <ol className="plain ap-steps">
          {steps.map((s, i) => (
            <StepRow
              key={s.kind === "slot" ? `d${s.die}` : s.kind}
              n={i + 1}
              step={s}
              next={i === 0}
              table={table}
              token={token}
              onDo={() => doStep(s)}
              onSkip={s.kind === "move" ? () => setNoMove(true) : s.kind === "slot" ? () => setSkipDice([...skipDice, s.die]) : undefined}
              onChange={s.kind === "slot" ? (next) => setOverrides({ ...overrides, [s.die]: next }) : undefined}
              alternatives={s.kind === "slot" ? (result?.plan?.alternatives[s.die]?.length ?? 0) : 0}
              onNextIdea={
                s.kind === "slot"
                  ? () => {
                      const alts = result?.plan?.alternatives[s.die]?.length ?? 0;
                      const { [s.die]: _drop, ...rest } = overrides;
                      setOverrides(rest);
                      setIdeas({ ...ideas, [s.die]: ((ideas[s.die] ?? 0) + 1) % (alts + 1) });
                    }
                  : undefined
              }
            />
          ))}
        </ol>
      )}
      <p className="muted small ap-note">Each step waits for your click. It plays only from what's on the table and players' sheets, never their hands.</p>
    </section>
  );
}
