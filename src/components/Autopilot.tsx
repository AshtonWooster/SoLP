// The Enemy autopilot in a GM character's turn popup (Game setting "Enemy autopilot"): the suggested
// turn from shared/autopilot.ts as a list of steps. The GM plays each one with a click (or a key),
// skips it, or changes it first. Nothing plays by itself.
//
// The plan holds still: a step played as suggested is ticked off and the rest stays as it was. It's
// planned again only when something it didn't expect happens (the GM played something else, moved a
// token by hand, skipped a step). Planning runs in a Web Worker (src/net/planner.ts).
import { TeamChip } from "./TeamsMenu.tsx";
import { findTeam, foesOf, teamOf, usesTeams } from "../../shared/teams.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Page } from "../../shared/character.ts";
import { BEHAVIOR_PRESETS, stepActions, stepKey, type Behavior, type BehaviorPreset, type Fact, type PlannedSlot, type PlanStep, type TurnPlan } from "../../shared/autopilot.ts";
import { pageOdds, percent } from "../../shared/clashOdds.ts";
import { clashableDice, egoLocked, threatDice, unopposedDice, validTargets, weaponDown } from "../../shared/engine.ts";
import { isMassAttack } from "../../shared/ruleset.ts";
import type { PageSource, TableAction, TableState, Token } from "../../shared/types.ts";
import { setPlanPreview, type PlanPreview } from "./autopilot/preview.ts";

interface Props {
  table: TableState;
  token: Token;
  /** How it plays: its own (this fight, or its encounter group's) over its template's. */
  behavior: Behavior | undefined;
  /** Its template's, for "Back to its template". */
  templateBehavior?: Behavior;
  /** Works out the plan; missing on a GM screen that joined the table instead of hosting it. */
  plan?: (opts: { skipDice: number[]; skip: string[]; noMove: boolean }) => Promise<TurnPlan | undefined>;
  act: (a: TableAction) => boolean;
}

/** What the plan depends on: when any of it changes, the rest of the turn may need planning again. */
function planKey(table: TableState, token: Token): string {
  const c = table.combat!;
  const hand = (c.decks[token.id]?.hand ?? []).map((x) => x.id).join(",");
  const slots = c.slots.map((s) => `${s.id}:${s.clashWith ?? ""}`).join(",");
  const hp = Object.values(table.tokens).map((t) => `${t.id}:${t.x},${t.y}:${t.resources.hp}:${t.resources.stagger}:${t.status?.panic ? "p" : ""}${t.status?.knockedOut ? "k" : ""}`).join(",");
  const own = JSON.stringify([token.behavior ?? null, token.sees ?? null, c.teamTactics ?? null]);
  return [c.round, c.turn, c.phase, token.id, token.resources.light, c.movementLeft, hand, slots, hp, (token.items ?? []).map((i) => `${i.id}:${i.uses ?? ""}:${i.count}`).join(","), own].join("|");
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
function landings(table: TableState, token: Token, targetId: string): { value: string; label: string; targetDie: number; unopposed?: boolean; versus?: Page; versusSlot?: string }[] {
  const c = table.combat!;
  const held = (d: number) => c.slots.find((s) => s.ownerId === targetId && s.die === d && !s.clashWith && c.pages[s.pageId]?.type !== "instant");
  const threats = threatDice(table, token, targetId);
  const out: { value: string; label: string; targetDie: number; unopposed?: boolean; versus?: Page; versusSlot?: string }[] = [];
  for (const d of clashableDice(table, token, targetId)) {
    const p = c.pages[held(d)!.pageId];
    out.push({ value: `c${d}`, label: `Clash ${p?.name || "their Page"} (die ${d + 1})${threats.includes(d) ? ", aimed at it" : ""}`, targetDie: d, versus: p, versusSlot: held(d)!.id });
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
  const edited = (patch: Partial<PlannedSlot>) => onChange({ ...step, ...patch, reason: "Changed by you.", score: 0, facts: [], parts: [], clashWin: undefined, expected: undefined });
  const pickPage = (key: string) => {
    const card = cards.find((x) => `${x.source}:${x.cardId}` === key);
    if (!card) return;
    const ts = validTargets(table, token, card.page);
    const keep = step.targets.filter((id) => ts.some((t) => t.id === id));
    const first = keep[0] ?? ts.find((t) => t.side !== token.side)?.id ?? ts[0]?.id;
    edited({ source: card.source, cardId: card.cardId, pageId: card.page.id, targets: isMassAttack(card.page.type) ? (keep.length ? keep : first ? [first] : []) : first ? [first] : [], targetDie: undefined, unopposed: undefined, versus: undefined });
  };
  const pickTarget = (id: string) => {
    if (mass) {
      const next = step.targets.includes(id) ? step.targets.filter((x) => x !== id) : [...step.targets, id];
      return edited({ targets: next });
    }
    const w = page && page.type !== "instant" ? landings(table, token, id)[0] : undefined;
    edited({ targets: [id], targetDie: w?.targetDie, unopposed: w?.unopposed, versus: w?.versusSlot });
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
            if (w) edited({ targetDie: w.targetDie, unopposed: w.unopposed, versus: w.versusSlot });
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

function Chips({ facts }: { facts: Fact[] }) {
  if (!facts.length) return null;
  return (
    <div className="row wrap ap-chips">
      {facts.map((f, i) => (
        <span key={i} className={"chip static ap-chip" + (f.tone ? ` ${f.tone}` : "")}>
          {f.text}
        </span>
      ))}
    </div>
  );
}

/** "Why?": the parts of a step's score as bars. */
function Why({ step }: { step: Extract<PlanStep, { parts: unknown }> }) {
  const max = Math.max(1, ...step.parts.map((p) => Math.abs(p.value)));
  return (
    <div className="ap-why" role="table" aria-label="Why this step">
      {step.parts.slice(0, 8).map((p) => (
        <div key={p.label} className="ap-why-row" role="row">
          <span role="cell">{p.label}</span>
          <span role="cell" className="ap-why-bar">
            <i className={p.value < 0 ? "neg" : ""} style={{ width: `${Math.max(3, (Math.abs(p.value) / max) * 100)}%` }} />
          </span>
          <span role="cell" className="ap-why-n">
            {p.value > 0 ? "+" : "−"}
            {Math.abs(p.value).toFixed(1)}
          </span>
        </div>
      ))}
      <span className="muted small ap-why-note">From practice runs with the real rules: its Passives, statuses and its targets' all count.</span>
    </div>
  );
}

function titleOf(step: PlanStep, table: TableState, token: Token): string {
  const c = table.combat!;
  switch (step.kind) {
    case "move":
      return `Move ${Math.max(Math.abs(step.x - token.x), Math.abs(step.y - token.y))} tiles`;
    case "end":
      return "End turn";
    case "item":
      return `Use ${step.name}`;
    case "recover":
      return `${step.how === "panic" ? "Calm" : "Revive"} ${table.tokens[step.tokenId]?.name ?? "an ally"}`;
    case "switch":
      return "Its morale breaks";
    case "slot":
      return `Speed Die ${step.die + 1}: ${c.pages[step.pageId]?.name || "Page"}`;
  }
}

/** What a step looks like on the map. */
function previewOf(step: PlanStep | undefined, table: TableState, token: Token, moveTo?: { x: number; y: number }): PlanPreview | null {
  if (!step || step.kind === "end" || step.kind === "switch") return null;
  const base = { tokenId: token.id, ...(moveTo ? { move: moveTo } : {}) };
  if (step.kind === "move") return { ...base, move: { x: step.x, y: step.y }, targets: [] };
  if (step.kind === "item") return { ...base, targets: [token.id], tone: "help", label: step.name };
  if (step.kind === "recover") return { ...base, targets: [step.tokenId], tone: "help", label: step.how === "panic" ? "Calm" : "Revive" };
  const c = table.combat!;
  const theirs = step.versus ? c.slots.find((s) => s.id === step.versus) : undefined;
  const dmg = Object.values(step.expected ?? {}).reduce((a, e) => a + e.damage, 0);
  const label = step.clashWin !== undefined ? `Clash · ${percent(step.clashWin)}` : dmg >= 1 ? `~${Math.round(dmg)} damage` : undefined;
  return {
    ...base,
    targets: step.targets,
    tone: "attack",
    ...(label ? { label } : {}),
    ...(theirs && theirs.targets[0] ? { versus: { from: theirs.ownerId, to: theirs.targets[0].tokenId, name: c.pages[theirs.pageId]?.name ?? "" } } : {}),
  };
}

/** One step of the plan with its buttons. */
function StepRow({ n, step, next, done, table, token, onDo, onSkip, onChange, alternatives, onNextIdea, onPickIdea, onHover }: {
  n: number;
  step: PlanStep;
  next: boolean;
  done: boolean;
  table: TableState;
  token: Token;
  onDo: () => void;
  onSkip?: () => void;
  onChange?: (s: PlannedSlot) => void;
  alternatives?: PlannedSlot[];
  onNextIdea?: () => void;
  onPickIdea?: (i: number) => void;
  onHover: (on: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [why, setWhy] = useState(false);
  const scored = "parts" in step ? step : undefined;
  if (done) {
    return (
      <li className="ap-step done">
        <div className="ap-step-head">
          <span className="ap-n" aria-hidden="true">✓</span>
          <strong>{titleOf(step, table, token)}</strong>
        </div>
      </li>
    );
  }
  return (
    <li className={"ap-step" + (next ? " next" : "")} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} onFocus={() => onHover(true)}>
      <div className="ap-step-head">
        <span className="ap-n" aria-hidden="true">{n}</span>
        <strong>{titleOf(step, table, token)}</strong>
      </div>
      {scored && scored.facts.length > 0 ? <Chips facts={scored.facts} /> : null}
      <p className="small ap-reason">{step.reason}</p>
      {why && scored && scored.parts.length > 0 && <Why step={scored} />}
      {editing && step.kind === "slot" && onChange && <SlotEditor table={table} token={token} step={step} onChange={onChange} />}
      <div className="row wrap ap-actions">
        <button type="button" className={next ? "primary small" : "small"} onClick={onDo} aria-keyshortcuts={next ? "Space P" : undefined}>
          {step.kind === "end" ? "End turn" : step.kind === "switch" ? "Play like Flee" : "Do it"}
          {next && <kbd className="ap-key">Space</kbd>}
        </button>
        {step.kind === "slot" && onChange && (
          <button type="button" className="small" aria-expanded={editing} onClick={() => setEditing(!editing)} aria-keyshortcuts={next ? "C" : undefined}>
            {editing ? "Done changing" : "Change"}
          </button>
        )}
        {scored && scored.parts.length > 0 && (
          <button type="button" className="small" aria-expanded={why} onClick={() => setWhy(!why)}>
            Why?
          </button>
        )}
        {!!alternatives?.length && onNextIdea && (
          <button type="button" className="small" onClick={onNextIdea} title="The next best idea for this Speed Die" aria-keyshortcuts={next ? "N" : undefined}>
            Next idea
          </button>
        )}
        {onSkip && (
          <button type="button" className="small link" onClick={onSkip} aria-keyshortcuts={next ? "S" : undefined}>
            {step.kind === "switch" ? "Keep fighting" : "Skip"}
          </button>
        )}
      </div>
      {next && !!alternatives?.length && onPickIdea && (
        <div className="ap-alts">
          <span className="muted small">Other ideas for this die</span>
          {alternatives.map((a, i) => (
            <button key={i} type="button" className="ap-alt" onClick={() => onPickIdea(i)} title={a.reason}>
              <span>{a.reason.split(":")[0].replace(/\.$/, "")}</span>
              <span className="row ap-alt-right">
                {a.facts[0] && <span className={"chip static ap-chip" + (a.facts[0].tone ? ` ${a.facts[0].tone}` : "")}>{a.facts[0].text}</span>}
                <span className="muted small">{a.score.toFixed(1)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

/** The preset chip: switch how this copy plays for this fight, or what it can see. */
export function PresetMenu({ token, behavior, templateBehavior, preset, act }: { token: Token; behavior: Behavior | undefined; templateBehavior?: Behavior; preset: BehaviorPreset; act: (a: TableAction) => boolean }) {
  const [open, setOpen] = useState(false);
  const label = BEHAVIOR_PRESETS.find((p) => p.value === preset)?.label ?? "Balanced";
  const set = (patch: Partial<Behavior>) => {
    act({ type: "setBehavior", tokenId: token.id, behavior: { ...(behavior ?? { preset: "balanced" }), ...patch } });
    setOpen(false);
  };
  return (
    <span className="ap-preset">
      <button type="button" className="chip ap-preset-chip" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} title="How it plays this fight">
        {label}
        {token.behavior ? " · this fight" : ""} ▾
      </button>
      {open && (
        <div className="ap-menu" role="menu" aria-label={`How ${token.name} plays this fight`}>
          <span className="muted small">This fight only</span>
          {BEHAVIOR_PRESETS.map((p) => (
            <button key={p.value} type="button" role="menuitemradio" aria-checked={p.value === preset} className={"ap-menu-item" + (p.value === preset ? " on" : "")} onClick={() => set({ preset: p.value, traits: undefined, priority: undefined })} title={p.hint}>
              <span>{p.label}</span>
              {p.value === preset && <span aria-hidden="true">✓</span>}
            </button>
          ))}
          <label className="inline small ap-menu-check">
            <input type="checkbox" checked={behavior?.sight === "all"} onChange={(e) => set({ sight: e.target.checked ? "all" : undefined })} /> Sees through walls
          </label>
          {token.behavior && (
            <button type="button" className="link small" onClick={() => (act({ type: "setBehavior", tokenId: token.id, behavior: null }), setOpen(false))}>
              Back to {templateBehavior ? "its template" : "Balanced"}
            </button>
          )}
        </div>
      )}
    </span>
  );
}

const typing = (el: EventTarget | null) => {
  const e = el as HTMLElement | null;
  return !!e && (e.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(e.tagName));
};

/**
 * The suggested turn, step by step. A step played as suggested is ticked off; anything else (the
 * GM's own moves in the panel below, a skip, a change) has the rest of the turn planned again.
 */
export function Autopilot({ table, token, behavior, templateBehavior, plan, act }: Props) {
  const [skipDice, setSkipDice] = useState<number[]>([]);
  const [skip, setSkip] = useState<string[]>([]);
  const [noMove, setNoMove] = useState(false);
  const [overrides, setOverrides] = useState<Record<number, PlannedSlot>>({});
  const [ideas, setIdeas] = useState<Record<number, number>>({});
  const [result, setResult] = useState<{ key: string; plan?: TurnPlan } | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [said, setSaid] = useState<string[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const expectUntil = useRef(0);
  const c = table.combat!;
  const turnKey = `${c.round}:${c.turn}:${token.id}`;
  const tableKey = planKey(table, token);
  const askKey = `${skipDice.join(",")}|${skip.join(",")}|${noMove}|${JSON.stringify(behavior ?? {})}`;
  const [planFor, setPlanFor] = useState(`${tableKey}|${askKey}`);
  const ask = useRef(0);

  // A new turn starts clean.
  useEffect(() => {
    setSkipDice([]);
    setSkip([]);
    setNoMove(false);
    setDone([]);
  }, [turnKey]);
  // The table changed: if it's the step just played, keep the plan; anything else plans again.
  useEffect(() => {
    if (Date.now() < expectUntil.current) return;
    setPlanFor(`${tableKey}|${askKey}`);
  }, [tableKey, askKey]);
  useEffect(() => {
    setOverrides({});
    setIdeas({});
    setDone([]);
    if (!plan) return;
    const id = ++ask.current;
    plan({ skipDice, skip, noMove })
      .then((p) => id === ask.current && setResult({ key: planFor, plan: p }))
      .catch(() => id === ask.current && setResult({ key: planFor, plan: undefined }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planFor]);

  const thinking = result?.key !== planFor;
  const steps = useMemo(() => {
    const base = !thinking ? (result?.plan?.steps ?? []) : [];
    return base.map((s) => {
      if (s.kind !== "slot") return s;
      if (overrides[s.die]) return overrides[s.die];
      const i = ideas[s.die] ?? 0;
      const alts = result?.plan?.alternatives[s.die] ?? [];
      return i > 0 && alts[i - 1] ? alts[i - 1] : s;
    });
  }, [result, thinking, overrides, ideas]);
  const nextIndex = steps.findIndex((s) => !done.includes(stepKey(s)));
  const moveStep = steps.find((s): s is Extract<PlanStep, { kind: "move" }> => s.kind === "move" && !done.includes("move"));

  // The map shows the step under the pointer, or the next one.
  useEffect(() => {
    const i = hover ?? nextIndex;
    const s = i >= 0 ? steps[i] : undefined;
    setPlanPreview(previewOf(s, table, token, s && s.kind !== "move" ? (moveStep ? { x: moveStep.x, y: moveStep.y } : undefined) : undefined));
  }, [hover, nextIndex, steps, table, token, moveStep]);
  useEffect(() => () => setPlanPreview(null), []);

  // Barks after it Knocks Out or Staggers someone this turn.
  const downAtStart = useRef<{ turn: string; ko: Set<string>; st: Set<string> }>({ turn: "", ko: new Set(), st: new Set() });
  if (downAtStart.current.turn !== turnKey) {
    const foes = Object.values(table.tokens).filter((t) => t.side !== token.side);
    downAtStart.current = { turn: turnKey, ko: new Set(foes.filter((t) => t.status?.knockedOut).map((t) => t.id)), st: new Set(foes.filter((t) => t.status?.staggered).map((t) => t.id)) };
  }
  const barks = useMemo(() => {
    const list = [...(result?.plan?.barks ?? [])];
    const foes = Object.values(table.tokens).filter((t) => t.side !== token.side);
    for (const b of (behavior?.barks ?? []).filter((x) => x.text.trim())) {
      if (b.when === "knockOut" && foes.some((t) => t.status?.knockedOut && !downAtStart.current.ko.has(t.id))) list.push(b.text);
      if (b.when === "stagger" && foes.some((t) => t.status?.staggered && !downAtStart.current.st.has(t.id))) list.push(b.text);
    }
    return [...new Set(list)].filter((t) => !said.includes(t)).slice(0, 2);
  }, [result, table, token, behavior, said]);

  const doStep = (step: PlanStep) => {
    const actions = stepActions(step, token.id);
    const asPlanned = step.kind !== "slot" || !overrides[step.die];
    if (asPlanned && step.kind !== "switch" && step.kind !== "end") expectUntil.current = Date.now() + 800;
    for (const [i, a] of actions.entries()) {
      if (!act(a)) {
        expectUntil.current = 0;
        // A Page aimed but not slotted: put it back down.
        if (i > 0) act({ type: "clearAim" });
        return;
      }
    }
    if (asPlanned) setDone((d) => [...d, stepKey(step)]);
    else expectUntil.current = 0;
  };
  const skipStep = (s: PlanStep) => {
    if (s.kind === "move") setNoMove(true);
    else if (s.kind === "slot") setSkipDice([...skipDice, s.die]);
    else setSkip([...skip, stepKey(s)]);
  };
  const nextIdea = (s: PlannedSlot) => {
    const alts = result?.plan?.alternatives[s.die]?.length ?? 0;
    const { [s.die]: _drop, ...rest } = overrides;
    setOverrides(rest);
    setIdeas({ ...ideas, [s.die]: ((ideas[s.die] ?? 0) + 1) % (alts + 1) });
  };

  // Keys: Space or P plays the next step, N the next idea, S skips, C opens Change. One press, one step.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || thinking || nextIndex < 0) return;
    const s = steps[nextIndex];
    const k = e.key.toLowerCase();
    if (k === " " || k === "p") {
      e.preventDefault();
      doStep(s);
    } else if (k === "n" && s.kind === "slot") nextIdea(s);
    else if (k === "s" && s.kind !== "end") skipStep(s);
    else if (k === "c" && s.kind === "slot") document.querySelector<HTMLButtonElement>(".ap-step.next button[aria-expanded]")?.click();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  if (!plan) return <p className="muted small autopilot">The autopilot works on the GM screen that hosts the table.</p>;
  if (c.phase !== "actions") return null;
  const preset = result?.plan?.preset ?? behavior?.preset ?? "balanced";
  return (
    <section className="autopilot" aria-label="Autopilot" aria-busy={thinking}>
      <header className="row-between">
        <div className="row">
          <strong>Autopilot</strong>
          <PresetMenu token={token} behavior={behavior} templateBehavior={templateBehavior} preset={preset} act={act} />
        </div>
        {!thinking && (
          <button type="button" className="link small" onClick={() => setPlanFor(`${tableKey}|${askKey}|${Date.now()}`)}>
            Plan again
          </button>
        )}
      </header>
      {usesTeams(table) && (
        <div className="ap-fights small">
          <span className="muted">Fights</span>
          {foesOf(table, teamOf(table, token)).map((id) => {
            const t = findTeam(table, id);
            return t ? <TeamChip key={id} team={t} /> : null;
          })}
          {foesOf(table, teamOf(table, token)).length === 0 && <span className="muted">nobody: at peace with every team</span>}
        </div>
      )}
      {thinking ? (
        <p className="muted small" role="status">Thinking…</p>
      ) : (
        <>
          {(result?.plan?.notes ?? []).length > 0 && (
            <ul className="plain ap-notes">
              {result!.plan!.notes.map((note, i) => (
                <li key={i} className={`ap-note-line ${note.kind}`}>
                  <span className="small">{note.text}</span>
                  {note.action && (
                    <button type="button" className="link small" onClick={() => act(note.action!)}>
                      {note.actionLabel}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {barks.length > 0 && (
            <div className="row wrap ap-barks">
              {barks.map((text) => (
                <button key={text} type="button" className="small" onClick={() => act({ type: "bark", tokenId: token.id, text }) && setSaid([...said, text])} title="Says this in the log">
                  Say “{text}”
                </button>
              ))}
            </div>
          )}
          <ol className="plain ap-steps">
            {steps.map((s, i) => (
              <StepRow
                key={stepKey(s)}
                n={i + 1}
                step={s}
                next={i === nextIndex}
                done={done.includes(stepKey(s))}
                table={table}
                token={token}
                onDo={() => doStep(s)}
                onSkip={s.kind !== "end" ? () => skipStep(s) : undefined}
                onChange={s.kind === "slot" ? (next) => setOverrides({ ...overrides, [s.die]: next }) : undefined}
                alternatives={s.kind === "slot" ? (result?.plan?.alternatives[s.die] ?? []).filter((_, j) => j !== (ideas[s.die] ?? 0) - 1) : undefined}
                onNextIdea={s.kind === "slot" ? () => nextIdea(s) : undefined}
                onPickIdea={
                  s.kind === "slot"
                    ? (j) => {
                        const all = result?.plan?.alternatives[s.die] ?? [];
                        const cur = (ideas[s.die] ?? 0) - 1;
                        const real = all.findIndex((x) => x === all.filter((_, k) => k !== cur)[j]);
                        const { [s.die]: _drop, ...rest } = overrides;
                        setOverrides(rest);
                        setIdeas({ ...ideas, [s.die]: real + 1 });
                      }
                    : undefined
                }
                onHover={(on) => setHover(on ? i : null)}
              />
            ))}
          </ol>
        </>
      )}
      <p className="muted small ap-note">Each step waits for you: Space or P plays the next, N tries another idea, S skips. It plays only from what's on the table and players' sheets, never their hands.</p>
    </section>
  );
}
