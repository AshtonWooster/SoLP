// A Learn lesson's practice table (shared/practice.ts): the board, the turn order, and the hand of
// whoever the learner plays, the same pieces the GM screen uses. Everything runs in this tab.
import { useMemo, useState } from "react";
import { PRESET_EFFECTS } from "../../../shared/effects.ts";
import { reachableTiles } from "../../../shared/engine.ts";
import { learnersTurn, type Practice } from "../../../shared/practice.ts";
import { LESSON_EFFECTS } from "../../../shared/scenarios.ts";
import { revealLog } from "../../../shared/secrets.ts";
import type { TableAction, TableState, Token } from "../../../shared/types.ts";
import { ActionPanel, PHASE_LABELS } from "../ActionPanel.tsx";
import { useClashPlayback } from "../ClashFx.tsx";
import { EffectsBar } from "../effects/StatusIcons.tsx";
import { Grid } from "../Grid.tsx";
import { ResourceTile } from "../player/Hud.tsx";
import { RulesText } from "../rules/RulesRef.tsx";
import { TurnOrder } from "../TurnOrder.tsx";

const LIBRARY = { ...PRESET_EFFECTS, ...LESSON_EFFECTS };

function Fighter({ t, active, mine }: { t: Token; active: boolean; mine: boolean }) {
  const r = t.resources;
  const status = [t.status?.knockedOut && (t.side === "player" ? "Knocked Out" : "Down"), t.status?.staggered && "Staggered", t.status?.panic && "Panicking"].filter(Boolean) as string[];
  return (
    <li className={"learn-fighter" + (active ? " active" : "") + (mine ? " mine" : "")}>
      <div className="learn-fighter-name">
        <span className="swatch" style={{ background: t.color }} aria-hidden="true" />
        <strong>{t.name}</strong>
        {mine && <span className="chip static">You</span>}
        {status.map((s) => (
          <span key={s} className="chip static warn">
            {s}
          </span>
        ))}
      </div>
      <div className="learn-fighter-res">
        <ResourceTile res={{ key: "hp", label: "Health", v: r.hp, max: r.maxHp }} />
        <ResourceTile res={{ key: "stagger", label: "Stagger", v: r.stagger, max: r.maxStagger }} />
        <ResourceTile res={{ key: "sanity", label: "Sanity", v: r.sanity, max: r.maxSanity }} />
        {mine && <ResourceTile res={{ key: "light", label: "Light", v: r.light, max: r.maxLight }} />}
      </div>
      <EffectsBar effects={t.effects ?? []} library={LIBRARY} size={26} />
    </li>
  );
}

export function TableStage({ practice, table, act, onReset }: { practice: Practice; table: TableState; act: (a: TableAction) => string | undefined; onReset: () => void }) {
  const [error, setError] = useState("");
  const { step, table: shown } = useClashPlayback(table);
  const c = shown.combat;
  const mine = practice.scenario.learner;
  const myTurn = !!table.combat && learnersTurn(practice);
  const active = c ? shown.tokens[c.order[c.turn]?.tokenId] : undefined;
  const me = myTurn && table.combat ? table.tokens[table.combat.order[table.combat.turn].tokenId] : undefined;
  const reachable = useMemo(
    () => (me && table.combat?.phase === "actions" && !table.combat.aim && table.combat.movementLeft > 0 ? reachableTiles(table, me, table.combat.movementLeft) : undefined),
    [me, table],
  );
  const send = (a: TableAction) => setError(act(a) ?? "");
  const outOfCombat = mine.map((id) => table.tokens[id]).filter(Boolean)[0];
  return (
    <div className="learn-table">
      <div className="learn-table-main">
        <div className="learn-board">
          <Grid
            state={shown}
            activeId={active?.id}
            reachable={step ? undefined : reachable}
            fx={step}
            onTokenClick={(t) => {
              const aim = table.combat?.aim;
              if (!myTurn || !aim) return;
              const page = table.combat!.pages[aim.pageId];
              if (page && (page.type === "massSummation" || page.type === "massIndividual")) send({ type: "aimTarget", tokenId: t.id });
              else send({ type: "slot", targets: [t.id] });
            }}
            onCellClick={(x, y) => {
              if (reachable?.has(`${x},${y}`)) send({ type: "turnMove", x, y });
            }}
          />
        </div>
        <ul className="learn-fighters">
          {Object.values(shown.tokens).map((t) => (
            <Fighter key={t.id} t={t} active={t.id === active?.id} mine={mine.includes(t.id)} />
          ))}
        </ul>
        <section className="learn-log" aria-label="Table log">
          <div className="row-between">
            <h3 className="learn-sub">Log</h3>
            <button type="button" className="link small" onClick={onReset}>
              Start this table over
            </button>
          </div>
          <ol reversed>
            {shown.log
              .map(revealLog)
              .slice(-14)
              .reverse()
              .map((l, i) => (
                <li key={shown.log.length - i}>
                  <RulesText text={l} />
                </li>
              ))}
          </ol>
        </section>
      </div>
      <div className="learn-table-side">
        {error && (
          <p className="error small" role="alert">
            {error}
          </p>
        )}
        {c ? (
          <>
            <section aria-label="Turn order">
              <h3 className="learn-sub">
                Round {c.round} · {active ? `${active.name}'s turn` : ""} · {PHASE_LABELS[c.phase]}
              </h3>
              <TurnOrder table={shown} />
            </section>
            {myTurn && me && !step ? (
              <section aria-label={`${me.name}'s turn`}>
                <ActionPanel table={table} token={me} canAct send={send} />
              </section>
            ) : (
              <p className="muted small">{step ? "Resolving…" : `${active?.name ?? "Someone"} is taking their turn…`}</p>
            )}
          </>
        ) : (
          <p className="muted small">{table.log.length ? "Out of combat." : "Out of combat. Make a Story Roll with the buttons below."}</p>
        )}
        {!c && outOfCombat && practice.scenario.id === "story-rest" && (
          <div className="learn-lab-buttons" role="group" aria-label="Story Roll">
            {["insight", "thievery", "charisma"].map((stat) => (
              <button key={stat} type="button" onClick={() => send({ type: "storyRoll", tokenId: outOfCombat.id, stat })}>
                {stat[0].toUpperCase() + stat.slice(1)} Story Roll
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
