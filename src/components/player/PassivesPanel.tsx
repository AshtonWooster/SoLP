// A player's Passives and Proficiencies in one place at the table, grouped by when they fire. With
// the preference "Advanced clash details" (shared/prefs.ts clashDetails) on, in combat the ones that
// matter right now come first, lit, each saying why; the rest dim. Reads only what the screen has.
import { useMemo, useState } from "react";
import type { Character } from "../../../shared/character.ts";
import type { EffectDef } from "../../../shared/effects.ts";
import { effectFacets, WHEN_FAMILIES, type Facets, type WhenFamily } from "../../../shared/facets.ts";
import { heldPassives, mattersNow, type HeldPassive, type Moment } from "../../../shared/mattersNow.ts";
import { passiveKey, stackPassives } from "../../../shared/passiveStacks.ts";
import { StackCount } from "../StackCount.tsx";
import { effectText } from "../effects/EffectBuilder.tsx";
import { RulesText } from "../rules/RulesRef.tsx";
import { StatusChips } from "../effects/Facets.tsx";
import { StatusLensProvider } from "../effects/StatusLens.tsx";

type View = "now" | "when" | "source";

interface Row {
  p: HeldPassive;
  f: Facets;
  text: string;
  why?: string;
  /** Copies of this Passive on the same source (two of one Passive on a Weapon): one row, a stack count. */
  count: number;
}

function PassiveRow({ r, library, state, short }: { r: Row; library: Record<string, EffectDef>; state?: "now" | "quiet"; short: boolean }) {
  return (
    <li className={"held-passive" + (state ? ` ${state}` : "")}>
      <div className="row-between">
        <span>
          <strong>{r.p.name}</strong>
          <StackCount count={r.count} /> <span className="muted small">{r.p.source}</span>
        </span>
        {state === "now" && r.why && <span className="tag now-tag">{r.why}</span>}
      </div>
      {r.text && (
        <p className={"small held-text" + (short ? " short" : "")}>
          <RulesText text={r.text} />
        </p>
      )}
      {Object.keys(r.f.statuses).length > 0 && (
        <div className="row wrap">
          <StatusChips f={r.f} library={library} />
        </div>
      )}
    </li>
  );
}

export function PassivesPanel({ c, library, gameId, moment, clashDetails }: { c: Character; library: Record<string, EffectDef>; gameId: string; moment: Moment | null; clashDetails: boolean }) {
  const showNow = clashDetails && !!moment;
  const [view, setView] = useState<View>(showNow ? "now" : "when");
  const [short, setShort] = useState(true);
  const rows: Row[] = useMemo(
    () =>
      // Copies on the same source fold into one row with a stack count.
      stackPassives(heldPassives(c, library), (p) => `${p.source}|${passiveKey(p)}`).map(({ passive: p, count }) => {
        const def = p.effectId ? library[p.effectId] : undefined;
        // Written on the sheet only: read it like a words-only library entry.
        const f = effectFacets(def ?? { name: p.name, kind: "passive", decay: "none", note: p.description, rules: [] }, library, p.effectId);
        const text = def?.rules.length ? effectText(def, library) : p.description || def?.note || "";
        return { p, f, text, why: mattersNow(f, moment, library), count };
      }),
    [c, library, moment],
  );
  const v: View = view === "now" && !showNow ? "when" : view;
  const byWhen = (list: Row[], state?: "quiet") =>
    WHEN_FAMILIES.map((w) => ({ w, items: list.filter((r) => (r.f.when.length ? r.f.when : (["always"] as WhenFamily[])).includes(w.value)) }))
      .filter((g) => g.items.length)
      .map((g) => (
        <section key={g.w.value} className="held-group">
          <h4>
            {g.w.heading} <span className="muted small">{g.items.length}</span>
            {moment?.when[g.w.value] && showNow && <span className="ok-text small"> · {moment.when[g.w.value]}</span>}
          </h4>
          <ul className="plain">
            {g.items.map((r) => (
              <PassiveRow key={r.p.key + g.w.value} r={r} library={library} state={state} short={short} />
            ))}
          </ul>
        </section>
      ));
  const sources = [...new Set(rows.map((r) => r.p.source))];
  const now = rows.filter((r) => r.why);
  return (
    <StatusLensProvider library={library} gameId={gameId} isGm={false} character={c}>
      <div className="passives-panel">
        <div className="row wrap passives-tools">
          <span className="seg" role="group" aria-label="View">
            {showNow && (
              <button type="button" className={v === "now" ? "on" : ""} aria-pressed={v === "now"} onClick={() => setView("now")}>
                Matters now
              </button>
            )}
            <button type="button" className={v === "when" ? "on" : ""} aria-pressed={v === "when"} onClick={() => setView("when")}>
              By when
            </button>
            <button type="button" className={v === "source" ? "on" : ""} aria-pressed={v === "source"} onClick={() => setView("source")}>
              By source
            </button>
          </span>
          <span className="spacer" />
          <span className="seg" role="group" aria-label="Words">
            <button type="button" className={short ? "" : "on"} aria-pressed={!short} onClick={() => setShort(false)}>
              Full
            </button>
            <button type="button" className={short ? "on" : ""} aria-pressed={short} onClick={() => setShort(true)}>
              Short
            </button>
          </span>
        </div>
        {rows.length === 0 && <p className="muted">No Passives or Proficiencies yet.</p>}
        {v === "now" && (
          <>
            <section className="held-group now">
              <h4>
                Matters now <span className="muted small">{now.length}</span>
              </h4>
              {now.length ? (
                <ul className="plain">
                  {now.map((r) => (
                    <PassiveRow key={r.p.key} r={r} library={library} state="now" short={short} />
                  ))}
                </ul>
              ) : (
                <p className="muted small">None of your Passives fire in this moment.</p>
              )}
            </section>
            {byWhen(rows.filter((r) => !r.why), "quiet")}
          </>
        )}
        {v === "when" && byWhen(rows)}
        {v === "source" &&
          sources.map((s) => (
            <section key={s} className="held-group">
              <h4>{s}</h4>
              <ul className="plain">
                {rows
                  .filter((r) => r.p.source === s)
                  .map((r) => (
                    <PassiveRow key={r.p.key} r={r} library={library} short={short} />
                  ))}
              </ul>
            </section>
          ))}
        {!clashDetails && <p className="muted small">Turn on Advanced clash details in your account settings to see which of these matter in each Clash.</p>}
      </div>
    </StatusLensProvider>
  );
}
