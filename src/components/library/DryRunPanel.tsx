import { proficiencyRanksOn } from "../../../shared/proficiencies.ts";
// Encounter dry run (shared/dryRun.ts): the Enemy autopilot plays this encounter against the party's
// real sheets a few dozen or hundred times, both sides, in a Web Worker on this screen. Nothing is
// saved and nothing is sent: it reads only what the encounter editor has already loaded.
import { equipmentBreaksOn } from "../../../shared/recipe.ts";
import { useEffect, useRef, useState } from "react";
import { BEHAVIOR_PRESETS, type BehaviorPreset } from "../../../shared/behavior.ts";
import type { Character } from "../../../shared/character.ts";
import type { DryRunInput, DryRunResult } from "../../../shared/dryRun.ts";
import type { EffectDef } from "../../../shared/effects.ts";
import { mergeBehavior } from "../../../shared/behavior.ts";
import { spotsFor, type Encounter, type PlaceableTemplate } from "../../../shared/encounters.ts";
import type { SeatProfile } from "../../../shared/engine.ts";
import { characterLoadout } from "../../../shared/plannerData.ts";
import { knockOutRulesOn, lineOfSightOn, nonLethalBlowsOn, forceDamageOn, reviveWithMedicineOn, roundOrderOn, wallsBlockMovementOn, weaponPropertiesOn, massAttackWeaponRangeOn, type GameDoc, type TableState } from "../../../shared/types.ts";
import { useDoc } from "../../api.ts";
import { startDryRun } from "../../net/planner.ts";

const FIGHTS = [20, 50, 100, 200];

/** Party win rate to a word: how the fight feels. */
function verdict(r: DryRunResult): { label: string; tone: string } {
  const win = r.partyWins / Math.max(1, r.fights);
  if (win >= 0.95 && r.partyDowns < 0.3) return { label: "Easy", tone: "good" };
  if (win >= 0.8) return { label: "Fair", tone: "good" };
  if (win >= 0.55) return { label: "Hard", tone: "warn" };
  return { label: "Deadly", tone: "bad" };
}

export function DryRunPanel({ gameId, enc, ready, party, effects, profile, table }: {
  gameId: string;
  enc: Encounter;
  ready: Record<string, PlaceableTemplate>;
  party: { uid: string; c: Character }[];
  effects: Record<string, EffectDef>;
  profile: (c: Character) => SeatProfile;
  table?: TableState;
}) {
  const game = useDoc<GameDoc>(`games/${gameId}`).data;
  const [playersPlay, setPlayersPlay] = useState<BehaviorPreset>("balanced");
  const [fights, setFights] = useState(50);
  const [running, setRunning] = useState<{ done: number; of: number } | null>(null);
  const [result, setResult] = useState<DryRunResult | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const groups = enc.groups.filter((g) => ready[g.templateId]);
  const map = table ? (enc.mapId && table.maps?.[enc.mapId] ? table.maps[enc.mapId] : table.map) : undefined;
  const width = map?.width ?? 16;
  const height = map?.height ?? 10;
  const canRun = groups.length > 0 && party.length > 0;

  const run = () => {
    const spots = spotsFor(groups, width, height, []);
    const input: DryRunInput = {
      map: { width, height, ...(map?.walls ? { walls: map.walls } : {}) },
      party: party.map(({ uid, c }) => ({ uid, profile: profile(c), loadout: characterLoadout(c, effects, { weaponProperties: weaponPropertiesOn(game), massAttackWeaponRange: massAttackWeaponRangeOn(game), equipmentBreaks: equipmentBreaksOn(game), proficiencyRanks: proficiencyRanksOn(game) }) })),
      enemies: groups.flatMap((g, gi) =>
        spots[gi].map((s) => ({ templateId: g.templateId, spawn: ready[g.templateId].spawn, x: s.x, y: s.y, behavior: mergeBehavior(ready[g.templateId].behavior, g.behavior) })),
      ),
      playerBehavior: { preset: playersPlay },
      fights,
      maxRounds: 10,
      seed: Date.now() % 100000,
      data: {
        effects,
        flags: {
          knockOutRules: knockOutRulesOn(game),
          reviveWithMedicine: reviveWithMedicineOn(game),
          nonLethalBlows: nonLethalBlowsOn(game),
          forceDamage: forceDamageOn(game),
          roundOrder: roundOrderOn(game),
          wallsBlockMovement: wallsBlockMovementOn(game),
          lineOfSight: lineOfSightOn(game),
        },
      },
    };
    setResult(null);
    setRunning({ done: 0, of: fights });
    const job = startDryRun(input, (done, partial) => {
      setRunning({ done, of: fights });
      setResult(partial);
    });
    stop.current = job.stop;
    void job.done.then((r) => {
      stop.current = null;
      setRunning(null);
      if (r) setResult(r);
    });
  };

  const r = result;
  const v = r && r.fights ? verdict(r) : undefined;
  const maxRound = r ? Math.max(1, ...r.rounds.map((x) => x ?? 0)) : 1;
  const enemies = r ? r.characters.filter((c) => c.side === "enemy").sort((a, b) => b.dealt - a.dealt) : [];
  const partyRows = r ? r.characters.filter((c) => c.side === "party").sort((a, b) => b.knockedOut - a.knockedOut) : [];
  const worst = partyRows[0];
  return (
    <section className="enc-dryrun" aria-label="Dry run">
      <h4>Dry run</h4>
      <p className="muted small">
        The autopilot plays this encounter against your party's sheets, both sides, many times over on this screen. Nothing is saved or sent. Players' hands are dealt at random each fight; reinforcements join from the start. A balance check, not a prediction.
      </p>
      <div className="row wrap">
        <label className="inline small">
          Players play like
          <select aria-label="How the party plays" value={playersPlay} onChange={(e) => setPlayersPlay(e.target.value as BehaviorPreset)}>
            {BEHAVIOR_PRESETS.filter((p) => p.value !== "flee").map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="inline small">
          Fights
          <select aria-label="How many fights" value={fights} onChange={(e) => setFights(Number(e.target.value))}>
            {FIGHTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {running ? (
          <button type="button" onClick={() => stop.current?.()}>
            Stop ({running.done}/{running.of})
          </button>
        ) : (
          <button type="button" className="primary" disabled={!canRun} onClick={run}>
            Run the dry run
          </button>
        )}
      </div>
      {!canRun && <p className="muted small">{party.length ? "Add a character to the encounter first." : "Your players need characters first."}</p>}
      {r && r.fights > 0 && (
        <div className="dryrun-result" aria-live="polite">
          <div className="row wrap dryrun-stats">
            <div>
              <div className="dryrun-big">{Math.round((r.partyWins / r.fights) * 100)}%</div>
              <span className="muted small">party wins</span>
            </div>
            <div>
              <div className="dryrun-big">{(r.rounds.reduce((a, n, i) => a + (n ?? 0) * i, 0) / r.fights).toFixed(1)}</div>
              <span className="muted small">rounds on average</span>
            </div>
            <div>
              <div className="dryrun-big">{r.partyDowns.toFixed(1)}</div>
              <span className="muted small">players Knocked Out per fight</span>
            </div>
            {v && <span className={`chip static ap-chip ${v.tone} dryrun-verdict`}>{v.label}</span>}
          </div>
          <span className="muted small">
            {r.fights} fights in {(r.ms / 1000).toFixed(1)} s{r.unfinished ? ` · ${r.unfinished} still going after 10 rounds` : ""}
            {r.enemyWins ? ` · the party lost ${r.enemyWins}` : ""}
          </span>
          <div className="dryrun-rounds" role="img" aria-label="How many rounds the fights took">
            {r.rounds.map((n, i) =>
              i > 0 ? (
                <div key={i} className="dryrun-bar">
                  <i style={{ height: `${((n ?? 0) / maxRound) * 100}%` }} />
                  <span className="muted small">{i}</span>
                </div>
              ) : null,
            )}
          </div>
          <table className="dryrun-table">
            <thead>
              <tr>
                <th>Character</th>
                <th>Knocked Out</th>
                <th>Damage dealt</th>
              </tr>
            </thead>
            <tbody>
              {[...partyRows, ...enemies].map((c, i) => (
                <tr key={i}>
                  <td>{c.name}</td>
                  <td>{Math.round((c.knockedOut / r.fights) * 100)}%</td>
                  <td>
                    {c.dealt}
                    {c.side === "enemy" && c === enemies[0] && enemies.length > 1 ? " · most dangerous" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {worst && worst.knockedOut / r.fights >= 0.4 && (
            <p className="small dryrun-hint">
              {worst.name} drops in {Math.round((worst.knockedOut / r.fights) * 100)}% of fights{enemies[0] ? `; ${enemies[0].name} deals the most` : ""}. To soften it, try a gentler Difficulty or a tactic that avoids them early.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
