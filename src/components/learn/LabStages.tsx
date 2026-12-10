// The Learn lessons' labs (shared/lessons.ts): a sample character's Resources, a Page to take apart,
// the Clash Lab and the damage lab. Each runs locally and tells the lesson what the learner did.
import { useEffect, useMemo, useState } from "react";
import type { DiceKind, Page } from "../../../shared/character.ts";
import { DEFAULT_STAT_FORMULAS } from "../../../shared/formulas.ts";
import { clashLab, hitLab, type ClashResult } from "../../../shared/practice.ts";
import { maxResources, PRIMARY_STATS, RANKS, UPKEEP_LIGHT } from "../../../shared/ruleset.ts";
import { SAMPLE_PAGES } from "../../../shared/scenarios.ts";
import type { FxRound, PanicType, TableState } from "../../../shared/types.ts";
import { useClashPlayback } from "../ClashFx.tsx";
import { Stepper } from "../Fields.tsx";
import { Grid } from "../Grid.tsx";
import { DiceIcon, dieName, dieRange } from "../player/DiceIcon.tsx";
import { ResourceTile } from "../player/Hud.tsx";
import { PvCard, typeLabel } from "../player/LorCard.tsx";

export interface LabProps {
  emit: (event: string) => void;
}

// ---- Resources ----

type Primary = Record<(typeof PRIMARY_STATS)[number]["key"], number>;

export function ResourcesStage({ emit }: LabProps) {
  const [rank, setRank] = useState(9);
  const [primary, setPrimary] = useState<Primary>({ fortitude: 1, prudence: 1, justice: 1, temperance: 1 });
  const max = maxResources({ rank, primary }, DEFAULT_STAT_FORMULAS);
  const [now, setNow] = useState({ hp: max.maxHp, stagger: max.maxStagger, sanity: 0, light: max.maxLight });
  const [panic, setPanic] = useState<PanicType | null>(null);
  const change = (patch: Partial<typeof now>) => {
    const next = { ...now, ...patch };
    next.hp = Math.max(0, Math.min(max.maxHp, next.hp));
    next.stagger = Math.max(0, Math.min(max.maxStagger, next.stagger));
    next.sanity = Math.max(-max.maxSanity, Math.min(max.maxSanity, next.sanity));
    next.light = Math.max(0, Math.min(max.maxLight, next.light));
    setNow(next);
    if (next.hp === 0) emit("resources:hp0");
    if (next.stagger === 0) emit("resources:stagger0");
    if (next.sanity === -max.maxSanity && !panic) {
      setPanic(2);
      emit("resources:panic");
    }
    if (patch.light !== undefined && patch.light < now.light) emit("resources:spent");
  };
  const rebuild = (r: number, p: Primary) => {
    setRank(r);
    setPrimary(p);
    const m = maxResources({ rank: r, primary: p }, DEFAULT_STAT_FORMULAS);
    setNow({ hp: m.maxHp, stagger: m.maxStagger, sanity: 0, light: m.maxLight });
    setPanic(null);
    emit("resources:changed");
  };
  const status = [now.hp === 0 && "Knocked Out", now.stagger === 0 && "Staggered", panic && "Panicking"].filter(Boolean) as string[];
  return (
    <div className="learn-lab learn-resources">
      <div className="learn-lab-row">
        <label className="learn-field">
          <span>Rank</span>
          <select value={rank} onChange={(e) => rebuild(Number(e.target.value), primary)} aria-label="Rank">
            {RANKS.map((r) => (
              <option key={r} value={r}>
                Rank {r}
              </option>
            ))}
          </select>
        </label>
        {PRIMARY_STATS.map((s) => (
          <label key={s.key} className="learn-field">
            <span>{s.label}</span>
            <Stepper label={s.label} value={primary[s.key]} min={0} max={10} onChange={(n) => rebuild(rank, { ...primary, [s.key]: n })} />
          </label>
        ))}
      </div>
      <div className="learn-res-tiles">
        <ResourceTile res={{ key: "hp", label: "Health", v: now.hp, max: max.maxHp }} />
        <ResourceTile res={{ key: "stagger", label: "Stagger Resist", v: now.stagger, max: max.maxStagger }} />
        <ResourceTile res={{ key: "sanity", label: "Sanity", v: now.sanity, max: max.maxSanity }} />
        <ResourceTile res={{ key: "light", label: "Light", v: now.light, max: max.maxLight }} />
      </div>
      <p className="learn-status" aria-live="polite">
        {status.length ? status.map((s) => <span key={s} className="chip static warn">{s}</span>) : <span className="muted small">Ready to fight.</span>}
      </p>
      <div className="learn-lab-buttons">
        <button type="button" onClick={() => change({ hp: now.hp - Math.ceil(max.maxHp / 4) })}>
          Hit for {Math.ceil(max.maxHp / 4)} damage
        </button>
        <button type="button" onClick={() => change({ stagger: now.stagger - Math.ceil(max.maxStagger / 3) })}>
          Hit for {Math.ceil(max.maxStagger / 3)} Stagger damage
        </button>
        <button type="button" onClick={() => change({ sanity: now.sanity - 5 })}>
          Lose 5 Clashes (−5 Sanity)
        </button>
        <button type="button" onClick={() => change({ light: now.light - 1 })} disabled={now.light === 0}>
          Use a Page (−1 Light)
        </button>
        <button
          type="button"
          onClick={() => {
            change({ light: now.light + UPKEEP_LIGHT });
            emit("resources:upkeep");
          }}
        >
          Upkeep (+{UPKEEP_LIGHT} Light)
        </button>
        <button type="button" className="link" onClick={() => rebuild(rank, primary)}>
          Start over
        </button>
      </div>
    </div>
  );
}

// ---- Reading a Page ----

type Part = "cost" | "type" | "die" | "counter";

const PART_TEXT: Record<Part, (p: Page) => string> = {
  cost: (p) => `Cost: ${p.cost} Light, paid when you slot it.`,
  type: (p) => `Page Type: ${typeLabel(p.type)}. It sets how far the Page reaches and how it Clashes.`,
  die: (p) => {
    const d = p.dice[0];
    return `${dieName(d.kind)} die, 1d${d.sides}+${d.basePower}: Final Power ${dieRange(d)}. It's an attack die, so a win deals damage.`;
  },
  counter: (p) => {
    const d = p.dice.find((x) => x.counter)!;
    return `Counter ${dieName(d.kind)} die (${dieRange(d)}). It waits on you to answer a One-Sided Attack.`;
  },
};

export function AnatomyStage({ emit }: LabProps) {
  const page = SAMPLE_PAGES.parry;
  const [part, setPart] = useState<Part | null>(null);
  const pick = (p: Part) => {
    setPart(p);
    emit(`part:${p}`);
  };
  return (
    <div className="learn-lab learn-anatomy">
      <div
        className={"learn-card-hotspots" + (part ? ` show-${part}` : "")}
        onClick={(e) => {
          const el = e.target as HTMLElement;
          if (el.closest(".pv-cost")) pick("cost");
          else if (el.closest(".pv-type")) pick("type");
          else if (el.closest(".dice-icon.counter")) pick("counter");
          else if (el.closest(".dice-icon")) pick("die");
        }}
      >
        <PvCard page={page} />
      </div>
      <div className="learn-parts">
        <div className="learn-lab-buttons" role="group" aria-label="Parts of the Page">
          {(["cost", "type", "die", "counter"] as Part[]).map((p) => (
            <button key={p} type="button" className={part === p ? "primary" : ""} aria-pressed={part === p} onClick={() => pick(p)}>
              {p === "cost" ? "Cost" : p === "type" ? "Page Type" : p === "die" ? "First die" : "Counter die"}
            </button>
          ))}
        </div>
        <p className="learn-callout" aria-live="polite">
          {part ? PART_TEXT[part](page) : "Tap a part of the card, or a button above."}
        </p>
      </div>
    </div>
  );
}

// ---- Clash Lab ----

const LAB_PAGES: Page[] = [SAMPLE_PAGES.strike, SAMPLE_PAGES.guard, SAMPLE_PAGES.lunge, SAMPLE_PAGES.crush, SAMPLE_PAGES.parry, SAMPLE_PAGES.jab, SAMPLE_PAGES.flail];

/** One side of the lab: which Page, and a fixed face for each of its dice (0: rolled). */
function SideEditor({ who, page, rolls, onPage, onRolls }: { who: string; page: Page; rolls: number[]; onPage: (p: Page) => void; onRolls: (r: number[]) => void }) {
  return (
    <fieldset className="learn-side">
      <legend>{who}</legend>
      <select aria-label={`${who}'s Page`} value={page.id} onChange={(e) => onPage(LAB_PAGES.find((p) => p.id === e.target.value)!)}>
        {LAB_PAGES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <ul className="learn-dice">
        {page.dice.map((d, i) => (
          <li key={d.id}>
            <DiceIcon dice={d} size={22} />
            <span className="small">
              {d.counter ? "Counter " : ""}
              {dieName(d.kind)} {dieRange(d)}
            </span>
            <select aria-label={`${who}'s die ${i + 1} roll`} value={rolls[i] ?? 0} onChange={(e) => onRolls(page.dice.map((_, j) => (j === i ? Number(e.target.value) : (rolls[j] ?? 0))))}>
              <option value={0}>Roll it</option>
              {Array.from({ length: d.sides }, (_, n) => (
                <option key={n} value={n + 1}>
                  Rolls {n + 1} (Power {n + 1 + d.basePower})
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

const OFFENSIVE: DiceKind[] = ["slash", "pierce", "blunt"];

/** What a Clash showed, as lesson events. */
export function clashEvents(r: ClashResult): string[] {
  const out = new Set<string>();
  const mineIsA = r.fx?.a === "you";
  for (const round of r.fx?.rounds ?? []) {
    const mine = mineIsA ? round.a : round.b;
    const theirs = mineIsA ? round.b : round.a;
    const iWon = round.result === (mineIsA ? "a" : "b");
    const theyWon = round.result === (mineIsA ? "b" : "a");
    if (round.result === "hit") out.add("clash:unopposed");
    if (round.result === "draw") out.add("clash:draw");
    if (iWon && mine && OFFENSIVE.includes(mine.kind)) out.add("clash:win");
    if ((mine?.kind === "block" || theirs?.kind === "block") && round.result !== "hit") out.add("clash:block");
    if ((iWon && mine?.kind === "evade") || (theyWon && theirs?.kind === "evade")) out.add("clash:evade");
  }
  return [...out];
}

function roundText(r: FxRound, mineIsA: boolean): string {
  const mine = mineIsA ? r.a : r.b;
  const theirs = mineIsA ? r.b : r.a;
  const die = (d?: { kind: DiceKind; power: number; counter?: boolean }) => (d ? `${d.counter ? "Counter " : ""}${dieName(d.kind)} ${d.power}` : "nothing");
  if (r.result === "hit") return `${die(r.a ?? r.b)} lands unopposed`;
  if (r.result === "draw") return `${die(mine)} vs ${die(theirs)}: Draw, both Negated`;
  const won = r.result === (mineIsA ? "a" : "b");
  return `${die(mine)} vs ${die(theirs)}: ${won ? "you win" : "Rival wins"}`;
}

export function ClashStage({ emit, initial }: LabProps & { initial?: Page }) {
  const [mine, setMine] = useState<Page>(initial ?? SAMPLE_PAGES.strike);
  const [theirs, setTheirs] = useState<Page>(SAMPLE_PAGES.guard);
  const [myRolls, setMyRolls] = useState<number[]>([]);
  const [theirRolls, setTheirRolls] = useState<number[]>([]);
  const [result, setResult] = useState<ClashResult | null>(null);
  const [runs, setRuns] = useState(0);
  const run = () => {
    const r = clashLab({ page: mine, rolls: myRolls }, { page: theirs, rolls: theirRolls });
    setResult(r);
    setRuns((n) => n + 1);
    for (const e of clashEvents(r)) emit(e);
  };
  const mineIsA = result?.fx?.a === "you";
  return (
    <div className="learn-lab learn-clash">
      <div className="learn-sides">
        <SideEditor who="Rookie" page={mine} rolls={myRolls} onPage={(p) => (setMine(p), setMyRolls([]))} onRolls={setMyRolls} />
        <SideEditor who="Rival" page={theirs} rolls={theirRolls} onPage={(p) => (setTheirs(p), setTheirRolls([]))} onRolls={setTheirRolls} />
      </div>
      <button type="button" className="primary big-button" onClick={run}>
        Clash!
      </button>
      {result && (
        <div className="learn-clash-result" key={runs}>
          <PlayBack before={result.before} after={result.table} />
          <ol className="learn-rounds">
            {result.fx?.rounds.map((r, i) => (
              <li key={i} className={`round-${r.result}`}>
                {roundText(r, mineIsA)}
              </li>
            ))}
          </ol>
          <p className="small">
            Rookie: {result.you.resources.hp} Health, {result.you.resources.stagger} Stagger Resist, Sanity {result.you.resources.sanity}. Rival: {result.rival.resources.hp} Health,{" "}
            {result.rival.resources.stagger} Stagger Resist, Sanity {result.rival.resources.sanity}.
          </p>
          <details className="learn-log">
            <summary>Full log</summary>
            <ul>
              {result.log.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </div>
  );
}

/** A board that plays one resolution: it shows the table before it, then the table after. */
export function PlayBack({ before, after }: { before: TableState; after: TableState }) {
  const [shown, setShown] = useState(before);
  useEffect(() => {
    const t = window.setTimeout(() => setShown(after), 60);
    return () => window.clearTimeout(t);
  }, [after]);
  const { step, table } = useClashPlayback(shown);
  return (
    <div className="learn-board small-board">
      <Grid state={table} fx={step} />
    </div>
  );
}

// ---- Damage ----

const LEVELS: { n: number; label: string }[] = [
  { n: 2, label: "Fatal (x2)" },
  { n: 1.5, label: "Weak (x1.5)" },
  { n: 1, label: "Normal (x1)" },
  { n: 0.5, label: "Endured (x0.5)" },
  { n: 0.25, label: "Ineffective (x0.25)" },
  { n: 0, label: "Immune (x0)" },
];

export function DamageStage({ emit }: LabProps) {
  const [power, setPower] = useState(5);
  const [kind, setKind] = useState<"slash" | "pierce" | "blunt">("slash");
  const [resist, setResist] = useState(1.5);
  const [staggerResist, setStaggerResist] = useState(1);
  const [staggered, setStaggered] = useState(false);
  const [last, setLast] = useState<{ damage: number; stagger: number; formula: string } | null>(null);
  const mult = staggered ? 2 : resist;
  const formula = useMemo(() => {
    const raw = power * mult;
    return `${power} × ${mult} = ${raw}${Number.isInteger(raw) ? "" : `, rounded up to ${Math.ceil(raw)}`}`;
  }, [power, mult]);
  const hit = () => {
    const r = hitLab({ power, kind, resist, staggerResist, staggered });
    setLast({ damage: r.damage, stagger: r.stagger, formula });
    emit("hit");
    emit(`hit:${resist}`);
    if (!Number.isInteger(power * mult)) emit("hit:rounded");
    if (staggered) emit("hit:staggered");
  };
  return (
    <div className="learn-lab learn-damage">
      <div className="learn-lab-row">
        <label className="learn-field">
          <span>Final Power</span>
          <Stepper label="Final Power" value={power} min={1} max={20} onChange={setPower} />
        </label>
        <label className="learn-field">
          <span>Damage Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Damage Type">
            <option value="slash">Slash</option>
            <option value="pierce">Pierce</option>
            <option value="blunt">Blunt</option>
          </select>
        </label>
        <label className="learn-field">
          <span>Dummy's Resistance</span>
          <select value={resist} onChange={(e) => setResist(Number(e.target.value))} aria-label="Dummy's Resistance">
            {LEVELS.map((l) => (
              <option key={l.n} value={l.n}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="learn-field">
          <span>Stagger Resistance</span>
          <select value={staggerResist} onChange={(e) => setStaggerResist(Number(e.target.value))} aria-label="Dummy's Stagger Resistance">
            {LEVELS.map((l) => (
              <option key={l.n} value={l.n}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="learn-check">
          <input type="checkbox" checked={staggered} onChange={(e) => setStaggered(e.target.checked)} /> Dummy is Staggered
        </label>
      </div>
      <p className="learn-formula" aria-live="polite">
        Damage: <strong>{formula}</strong>
      </p>
      <button type="button" className="primary big-button" onClick={hit}>
        Hit the dummy
      </button>
      {last && (
        <p className="learn-callout" aria-live="polite">
          The dummy took <strong>{last.damage}</strong> damage and <strong>{last.stagger}</strong> Stagger damage ({last.formula}).
        </p>
      )}
    </div>
  );
}
