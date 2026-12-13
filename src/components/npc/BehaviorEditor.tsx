// How the Enemy autopilot plays this character (shared/behavior.ts): a preset, six traits, who it goes
// after, notes on its Pages, tactics, Difficulty, how much it likes giving each status, what it can
// see, its morale and lines to say, plus the goals read from its own Passives. Saved on the template;
// a template without one plays Balanced.
import { healBelowOf } from "../../../shared/behavior.ts";
import { X } from "lucide-react";
import {
  BARK_WHENS,
  BEHAVIOR_PRESETS,
  blunderRate,
  LIKES,
  MAX_BARKS,
  MAX_TACTICS,
  PAGE_HINTS,
  TACTIC_DOS,
  TARGET_PRIORITIES,
  TRAITS,
  priorityOf,
  traitsOf,
  type Behavior,
  type BarkWhen,
  type BehaviorPreset,
  type Like,
  type PageHint,
  type Tactic,
  type TacticDo,
  type TargetPriority,
  type Trait,
} from "../../../shared/behavior.ts";
import { passiveGoals, supportKinds, type SupportKind } from "../../../shared/autopilot.ts";
import type { NpcTemplate } from "../../../shared/character.ts";
import { alphabetical, blankCheck, CHECK_OPTIONS, PRESET_EFFECTS, type CheckKind, type EffectDef } from "../../../shared/effects.ts";
import { linkedEffects, npcPages } from "../../../shared/ruleset.ts";
import { CheckPiece, statusOptions } from "../effects/EffectBuilder.tsx";
import { useLibrary } from "../effects/library.tsx";
import { NumberInput } from "../Fields.tsx";
import { RangeInput } from "../RangeInput.tsx";

/** A tactic's "then" part, with what it needs: a preset, a Page, who to go after, or a number. */
function blankDo(kind: TacticDo["kind"], pages: { id: string }[]): TacticDo {
  switch (kind) {
    case "preset":
      return { kind, preset: "berserker" };
    case "preferPage":
    case "avoidPage":
      return { kind, pageId: pages[0]?.id ?? "" };
    case "priority":
      return { kind, priority: "lowestHealth" };
    case "keepAway":
      return { kind, n: 3 };
    case "holdLight":
      return { kind, n: 2 };
    default:
      return { kind } as TacticDo;
  }
}

function TacticRow({ tactic, i, pages, library, onChange, onRemove }: { tactic: Tactic; i: number; pages: { id: string; name: string }[]; library: Record<string, EffectDef>; onChange: (t: Tactic) => void; onRemove: () => void }) {
  const d = tactic.do;
  return (
    <li className="behavior-tactic">
      <div className="row wrap behavior-tactic-head">
        <strong className="small">Tactic {i + 1}: when</strong>
        {!tactic.checks.length && <span className="muted small">always</span>}
        <button type="button" className="icon" aria-label={`Remove tactic ${i + 1}`} onClick={onRemove}>
          <X aria-hidden="true" />
        </button>
      </div>
      {tactic.checks.map((c, j) => (
        <CheckPiece key={j} index={j} check={c} library={library} onChange={(c2) => onChange({ ...tactic, checks: tactic.checks.map((x, k) => (k === j ? c2 : x)) })} onRemove={() => onChange({ ...tactic, checks: tactic.checks.filter((_, k) => k !== j) })} />
      ))}
      <div className="row wrap">
        <select aria-label={`Add a check to tactic ${i + 1}`} className="piece add" value="" disabled={tactic.checks.length >= 4} onChange={(e) => onChange({ ...tactic, checks: [...tactic.checks, blankCheck(e.target.value as CheckKind)] })}>
          <option value="">+ Only if…</option>
          {alphabetical(CHECK_OPTIONS).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <div className="row wrap behavior-tactic-then">
        <strong className="small">then it</strong>
        <select aria-label={`What tactic ${i + 1} does`} value={d.kind} onChange={(e) => onChange({ ...tactic, do: blankDo(e.target.value as TacticDo["kind"], pages) })}>
          {TACTIC_DOS.map((o) => (
            <option key={o.value} value={o.value} title={o.hint}>
              {o.label}
            </option>
          ))}
        </select>
        {d.kind === "preset" && (
          <select aria-label="Plays like" value={d.preset} onChange={(e) => onChange({ ...tactic, do: { kind: "preset", preset: e.target.value as BehaviorPreset } })}>
            {BEHAVIOR_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        )}
        {(d.kind === "preferPage" || d.kind === "avoidPage") && (
          <select aria-label="Which Page" value={d.pageId} onChange={(e) => onChange({ ...tactic, do: { kind: d.kind, pageId: e.target.value } })}>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || "Page"}
              </option>
            ))}
          </select>
        )}
        {d.kind === "priority" && (
          <select aria-label="Goes after" value={d.priority} onChange={(e) => onChange({ ...tactic, do: { kind: "priority", priority: e.target.value as TargetPriority } })}>
            {TARGET_PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        )}
        {(d.kind === "keepAway" || d.kind === "holdLight") && (
          <span className="inline small">
            <NumberInput label={d.kind === "keepAway" ? "Tiles" : "Light"} value={d.n} min={1} max={20} onChange={(n) => onChange({ ...tactic, do: { kind: d.kind, n: Math.max(1, Math.min(20, Math.round(n))) } })} />
            {d.kind === "keepAway" ? "tiles" : "Light"}
          </span>
        )}
      </div>
    </li>
  );
}

const SUPPORT_LABELS: Record<SupportKind, string> = { heals: "Heals", shields: "Shields", buffs: "Good statuses", cleanses: "Cleanses", calms: "Calms" };

export function BehaviorEditor({ t, update }: { t: NpcTemplate; update: (fn: (d: NpcTemplate) => void) => void }) {
  const b: Behavior = t.behavior ?? { preset: "balanced" };
  const traits = traitsOf(b);
  const presetTraits = traitsOf({ preset: b.preset });
  const set = (fn: (b: Behavior) => void) =>
    update((d) => {
      const next: Behavior = structuredClone(d.behavior ?? { preset: "balanced" });
      fn(next);
      if (next.traits && !Object.keys(next.traits).length) delete next.traits;
      if (next.pageHints && !Object.keys(next.pageHints).length) delete next.pageHints;
      d.behavior = next;
    });
  const preset = BEHAVIOR_PRESETS.find((p) => p.value === b.preset) ?? BEHAVIOR_PRESETS[0];
  const pages = npcPages(t).map((x) => x.page);
  const library = useLibrary()?.library ?? PRESET_EFFECTS;
  const goals = passiveGoals({ passiveEffects: linkedEffects(t, library), pages }, (id) => library[id]);
  const statuses = statusOptions(library);
  const tactics = b.tactics ?? [];
  const barks = b.barks ?? [];
  const setTactics = (list: Tactic[]) => set((x) => void (list.length ? (x.tactics = list) : delete x.tactics));
  const setBarks = (list: NonNullable<Behavior["barks"]>) => set((x) => void (list.length ? (x.barks = list) : delete x.barks));
  const mistakes = blunderRate(b);
  return (
    <details className="enemy-pages npc-behavior">
      <summary>
        Autopilot behaviour <span className="muted small">· {preset.label}</span>
      </summary>
      <p className="muted small">
        How the Enemy autopilot plays this character on your GM screen: it suggests each step and waits for your click. The
        autopilot needs Enemy autopilot on in Game settings.
      </p>
      <label className="field">
        <span>Plays like</span>
        <select aria-label="Behaviour preset" value={b.preset} onChange={(e) => set((x) => void ((x.preset = e.target.value as Behavior["preset"]), delete x.traits, delete x.priority))}>
          {BEHAVIOR_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <span className="muted small">{preset.hint}</span>
      </label>
      <div className="behavior-traits">
        {TRAITS.map((tr) => (
          <label key={tr.value} className="behavior-trait">
            <span className="row-between">
              <strong className="small">{tr.label}</strong>
              <span className="muted small">
                {traits[tr.value]}
                {traits[tr.value] !== presetTraits[tr.value] && (
                  <button type="button" className="link small" onClick={(e) => (e.preventDefault(), set((x) => void delete x.traits?.[tr.value]))}>
                    {" "}
                    Reset
                  </button>
                )}
              </span>
            </span>
            <RangeInput
              min={0}
              max={10}
              step={1}
              aria-label={tr.label}
              value={traits[tr.value]}
              onChange={(e) => set((x) => void ((x.traits ??= {})[tr.value as Trait] = Number(e.target.value)))}
            />
            <span className="row-between muted small">
              <span>{tr.low}</span>
              <span>{tr.high}</span>
            </span>
          </label>
        ))}
      </div>
      <label className="field">
        <span>Goes after first</span>
        <select aria-label="Target priority" value={priorityOf(b)} onChange={(e) => set((x) => void (x.priority = e.target.value as TargetPriority))}>
          {TARGET_PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <div className="behavior-heal">
        <label className="behavior-trait">
          <span className="row-between">
            <strong className="small">Heal allies below</strong>
            <span className="muted small">
              {healBelowOf(b)}% Health
              {b.healBelow !== undefined && (
                <button type="button" className="link small" onClick={(e) => (e.preventDefault(), set((x) => void delete x.healBelow))}>
                  {" "}
                  Reset
                </button>
              )}
            </span>
          </span>
          <RangeInput min={10} max={100} step={5} aria-label="Heal allies below" value={healBelowOf(b)} onChange={(e) => set((x) => void (x.healBelow = Number(e.target.value)))} />
          <span className="row-between muted small">
            <span>Only when nearly down</span>
            <span>Top everyone up</span>
          </span>
        </label>
        {(() => {
          const helpers = pages.map((p) => ({ p, kinds: supportKinds(p, (id) => library[id]) })).filter((x) => x.kinds.length);
          return (
            <div className="behavior-support">
              <strong className="small">Pages that help allies</strong>
              {helpers.length ? (
                <>
                  <span className="muted small">Found from each Page's effects on its target. The autopilot tries these on hurt or troubled allies; a Healer puts them first.</span>
                  {helpers.map(({ p, kinds }) => (
                    <span key={p.id} className="row-between small">
                      <span>{p.name || "Page"}</span>
                      <span className="muted">{kinds.map((k) => SUPPORT_LABELS[k]).join(", ")}</span>
                    </span>
                  ))}
                </>
              ) : (
                <span className="muted small">None of its Pages heals, shields, cleanses or buffs its target, so it can only help allies with Instant Pages, items, calming and reviving.</span>
              )}
            </div>
          );
        })()}
      </div>
      <label className="inline small">
        <input type="checkbox" checked={b.avoidDown !== false} onChange={(e) => set((x) => void (e.target.checked ? delete x.avoidDown : (x.avoidDown = false)))} />
        Leave Knocked Out characters alone
      </label>
      {pages.length > 0 && (
        <div className="behavior-pages">
          <strong className="small">Its Pages</strong>
          <span className="muted small">{PAGE_HINTS.map((h) => `${h.label}: ${h.hint.toLowerCase()}`).join(". ")}.</span>
          {pages.map((p) => (
            <label key={p.id} className="row-between small">
              <span>{p.name || "Page"}</span>
              <select aria-label={`How it uses ${p.name || "this Page"}`} value={b.pageHints?.[p.id] ?? ""} onChange={(e) => set((x) => void (e.target.value ? ((x.pageHints ??= {})[p.id] = e.target.value as PageHint) : delete x.pageHints?.[p.id]))}>
                <option value="">Whenever it's best</option>
                {PAGE_HINTS.map((h) => (
                  <option key={h.value} value={h.value} title={h.hint}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      <div className="behavior-block">
        <strong className="small">Tactics</strong>
        <span className="muted small">Checked every turn, with the effect builder's checks: "my" is this character, "their" the target it's thinking about. If several switch how it plays, the first wins.</span>
        <ol className="plain behavior-tactics">
          {tactics.map((tc, i) => (
            <TacticRow key={i} tactic={tc} i={i} pages={pages} library={library} onChange={(next) => setTactics(tactics.map((x, j) => (j === i ? next : x)))} onRemove={() => setTactics(tactics.filter((_, j) => j !== i))} />
          ))}
        </ol>
        {tactics.length < MAX_TACTICS && (
          <button type="button" className="small" onClick={() => setTactics([...tactics, { checks: [{ ...blankCheck("health"), cmp: "atMost", n: 50 }], do: { kind: "preset", preset: "berserker" } }])}>
            + Tactic
          </button>
        )}
      </div>

      {goals.length > 0 && (
        <div className="behavior-block">
          <strong className="small">Its Passives want</strong>
          <span className="muted small">Read from its Passives and Dice effects. The autopilot gives a little extra to moves that set these up. Untick one to ignore it.</span>
          {goals.map((g) => (
            <label key={g.key} className="inline small behavior-goal">
              <input type="checkbox" checked={!b.ignoreGoals?.includes(g.key)} onChange={(e) => set((x) => {
                const list = new Set(x.ignoreGoals ?? []);
                if (e.target.checked) list.delete(g.key);
                else list.add(g.key);
                if (list.size) x.ignoreGoals = [...list];
                else delete x.ignoreGoals;
              })} />
              <span>
                <strong>{g.text}</strong> <span className="muted">· from {g.from}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      <div className="behavior-block">
        <strong className="small">Difficulty</strong>
        <RangeInput min={0} max={10} step={1} aria-label="Difficulty" value={b.difficulty ?? 10} onChange={(e) => set((x) => void (Number(e.target.value) >= 10 ? delete x.difficulty : (x.difficulty = Number(e.target.value))))} />
        <span className="row-between muted small">
          <span>Gentle: often a lesser idea</span>
          <span>Sharp: always its best</span>
        </span>
        <span className="muted small">{mistakes > 0 ? `Picks a lesser idea on purpose about ${Math.round(mistakes * 100)}% of the time.` : "Always picks its best idea."}</span>
      </div>

      <div className="behavior-block">
        <strong className="small">What it can see</strong>
        <span className="muted small">With Line of sight on, or fog on the map, walls hide characters from it. You can always let it see someone from its turn.</span>
        <label className="inline small">
          <input type="checkbox" checked={b.sight === "all"} onChange={(e) => set((x) => void (e.target.checked ? (x.sight = "all") : delete x.sight))} />
          Sees through walls
        </label>
        <label className="inline small">
          Sees at most
          <NumberInput label="Sight range in tiles" value={b.sightRange ?? 0} min={0} max={99} onChange={(n) => set((x) => void (Math.round(n) >= 1 ? (x.sightRange = Math.min(99, Math.round(n))) : delete x.sightRange))} />
          tiles (0: no limit)
        </label>
      </div>

      <div className="behavior-block">
        <strong className="small">Morale</strong>
        <span className="muted small">When it would rather run, the autopilot suggests Flee for the rest of the fight. Never on its own.</span>
        <label className="inline small">
          Runs below
          <NumberInput label="Runs below this percent of Health" value={b.morale?.below ?? 0} min={0} max={100} onChange={(n) => set((x) => {
            const m = { ...(x.morale ?? {}) };
            if (Math.round(n) > 0) m.below = Math.min(100, Math.round(n));
            else delete m.below;
            if (Object.keys(m).length) x.morale = m;
            else delete x.morale;
          })} />
          % Health (0: never)
        </label>
        <label className="inline small">
          <input type="checkbox" checked={!!b.morale?.leaderFalls} onChange={(e) => set((x) => {
            const m = { ...(x.morale ?? {}) };
            if (e.target.checked) m.leaderFalls = true;
            else delete m.leaderFalls;
            if (Object.keys(m).length) x.morale = m;
            else delete x.morale;
          })} />
          Runs when its side's leaders are down
        </label>
        <label className="inline small">
          <input type="checkbox" checked={!!b.leader} onChange={(e) => set((x) => void (e.target.checked ? (x.leader = true) : delete x.leader))} />
          It's a leader (for allies' morale and "Protect the leader")
        </label>
      </div>

      {statuses.length > 0 && (
        <details className="behavior-block">
          <summary className="small">
            <strong>How much it likes giving each status</strong>
          </summary>
          <span className="muted small">Bleed and Burn count about what they'd deal over the next rounds; others by what they change.</span>
          {statuses.map((st) => (
            <label key={st.value} className="row-between small">
              <span>{st.label}</span>
              <select aria-label={`How much it likes giving ${st.label}`} value={b.likes?.[st.value] ?? 2} onChange={(e) => set((x) => {
                const v = Number(e.target.value) as Like;
                const likes = { ...(x.likes ?? {}) };
                if (v === 2) delete likes[st.value];
                else likes[st.value] = v;
                if (Object.keys(likes).length) x.likes = likes;
                else delete x.likes;
              })}>
                {LIKES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </details>
      )}

      <div className="behavior-block">
        <strong className="small">Lines it says</strong>
        <span className="muted small">At the right moment its turn offers a button that says one in the log. No AI service: only what you write.</span>
        {barks.map((bk, i) => (
          <div key={i} className="row behavior-bark">
            <select aria-label={`When line ${i + 1} fits`} value={bk.when} onChange={(e) => setBarks(barks.map((x, j) => (j === i ? { ...x, when: e.target.value as BarkWhen } : x)))}>
              {BARK_WHENS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
            <input aria-label={`Line ${i + 1}`} value={bk.text} maxLength={140} placeholder="One down. Who's next?" onChange={(e) => setBarks(barks.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
            <button type="button" className="icon" aria-label={`Remove line ${i + 1}`} onClick={() => setBarks(barks.filter((_, j) => j !== i))}>
              <X aria-hidden="true" />
            </button>
          </div>
        ))}
        {barks.length < MAX_BARKS && (
          <button type="button" className="small" onClick={() => setBarks([...barks, { when: "knockOut", text: "" }])}>
            + Line
          </button>
        )}
      </div>
    </details>
  );
}
