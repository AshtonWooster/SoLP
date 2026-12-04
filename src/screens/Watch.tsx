// Spectators (shared/watch.ts): the board, read-only, for anyone with the watch link, without an
// account; or, with ?overlay=1, a see-through overlay of the turn order, Health and Stagger and the
// Clashes, for streaming software.
import { signInAnonymously } from "firebase/auth";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { withheld } from "../../shared/secrets.ts";
import { isWatchCode } from "../../shared/watch.ts";
import { activeToken } from "../../shared/engine.ts";
import type { TableState, Token } from "../../shared/types.ts";
import { useClashPlayback, type FxStep } from "../components/ClashFx.tsx";
import { Grid } from "../components/Grid.tsx";
import { MapView } from "../components/maps/MapView.tsx";
import { TurnOrder } from "../components/TurnOrder.tsx";
import { ConnectionBadge } from "../components/Status.tsx";
import { useSpeedRollPlayback } from "../components/SpeedRollFx.tsx";
import { auth } from "../firebase.ts";
import { useClient } from "../net/hooks.ts";
import { registerWatcher } from "../watch.ts";

type Joined = { status: "joining" } | { status: "off"; message: string } | { status: "ok"; uid: string; gameId: string };

export function Watch() {
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  const overlay = params.get("overlay") === "1";
  const [joined, setJoined] = useState<Joined>({ status: "joining" });

  useEffect(() => {
    let live = true;
    (async () => {
      if (!isWatchCode(code)) return setJoined({ status: "off", message: "That isn't a watch link. Ask the GM for it again." });
      try {
        const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
        const gameId = await registerWatcher(user.uid, code);
        if (!live) return;
        setJoined(gameId ? { status: "ok", uid: user.uid, gameId } : { status: "off", message: "This watch link was turned off. Ask the GM for the new one." });
      } catch {
        if (live) setJoined({ status: "off", message: "Couldn't open this watch link. It may have been turned off, or the GM made a new one." });
      }
    })();
    return () => void (live = false);
  }, [code]);

  // The overlay is see-through, for streaming software.
  useEffect(() => {
    if (!overlay) return;
    document.documentElement.classList.add("watch-overlay-page");
    return () => document.documentElement.classList.remove("watch-overlay-page");
  }, [overlay]);

  if (joined.status === "joining") return <p className={overlay ? "sr-only" : "center muted watch-msg"}>Opening the table…</p>;
  if (joined.status === "off") return overlay ? null : <p className="center watch-msg">{joined.message}</p>;
  return <Watching gameId={joined.gameId} uid={joined.uid} overlay={overlay} />;
}

function Watching({ gameId, uid, overlay }: { gameId: string; uid: string; overlay: boolean }) {
  const { snapshot } = useClient(gameId, uid, "board");
  const { step, table } = useClashPlayback(snapshot.table);
  const speed = useSpeedRollPlayback(snapshot.table);
  if (!table) {
    if (overlay) return null;
    return (
      <main className="center watch-msg">
        <p className="muted">{snapshot.status === "closed" ? snapshot.message : "Waiting for the GM's screen to open…"}</p>
      </main>
    );
  }
  if (overlay) return <StreamOverlay table={table} step={step} />;
  const combat = table.combat;
  return (
    <main className="board watch-board">
      <header className="board-header">
        <h2>{table.map.name}</h2>
        <span className="chip static">Watching</span>
        <ConnectionBadge status={snapshot.status} />
        {combat && <span className="muted">Round {combat.round}</span>}
      </header>
      <div className={combat ? "board-layout" : ""}>
        <div className="board-map">
          <MapView key={table.map.id ?? ""}>
            <Grid state={table} activeId={combat ? activeToken(table)?.id : undefined} fx={step} speed={speed} fog="players" />
          </MapView>
        </div>
        {combat && (
          <aside className="board-side">
            <TurnOrder table={table} speed={speed} />
          </aside>
        )}
      </div>
    </main>
  );
}

const pct = (n: number, max: number) => (max > 0 ? Math.max(0, Math.min(100, (n / max) * 100)) : 0);

/** Health and Stagger bars, unless the GM keeps them secret. */
function Bars({ t }: { t: Token }) {
  return (
    <span className="ov-bars">
      {!withheld(t, "hp") && (
        <span className="ov-bar hp" title={`Health ${t.resources.hp}/${t.resources.maxHp}`}>
          <span style={{ width: `${pct(t.resources.hp, t.resources.maxHp)}%` }} />
          <em>{t.resources.hp}</em>
        </span>
      )}
      {!withheld(t, "stagger") && (
        <span className="ov-bar stagger" title={`Stagger ${t.resources.stagger}/${t.resources.maxStagger}`}>
          <span style={{ width: `${pct(t.resources.stagger, t.resources.maxStagger)}%` }} />
          <em>{t.resources.stagger}</em>
        </span>
      )}
    </span>
  );
}

/** The stream overlay: turn order with bars down the left, the Clash playing along the bottom. */
function StreamOverlay({ table, step }: { table: TableState; step: FxStep | null }) {
  const c = table.combat;
  const order = (c?.order ?? []).map((e) => table.tokens[e.tokenId]).filter((t): t is Token => !!t);
  const fighters = order.length ? order : Object.values(table.tokens).filter((t) => t.side === "player");
  const r = step ? step.fx.rounds[step.round] : undefined;
  const a = step ? table.tokens[step.fx.a] : undefined;
  const b = step ? table.tokens[step.fx.b] : undefined;
  const shown = step && step.stage !== "intro" && step.stage !== "roll";
  return (
    <div className="stream-overlay">
      <ol className="ov-order" aria-label={c ? `Round ${c.round}` : "Party"}>
        {c && <li className="ov-round">Round {c.round}</li>}
        {fighters.map((t) => (
          <li key={t.id} className={`ov-row ${t.side}` + (c && c.order[c.turn]?.tokenId === t.id ? " current" : "") + (t.status?.knockedOut ? " ko" : "")}>
            <span className="ov-face" style={{ background: t.portrait ? `center / cover url("${t.portrait}"), ${t.color}` : t.color }} />
            <span className="ov-name">{t.name}</span>
            <Bars t={t} />
          </li>
        ))}
      </ol>
      {step && a && (
        <div className="ov-clash" role="status">
          <span className="ov-side a">
            <strong>{a.name}</strong> <span className="muted">{step.fx.pageA}</span>
            {shown && r?.a && <b className="ov-die">{r.a.power}</b>}
          </span>
          <span className="ov-vs">{step.fx.pageB ? "Clash" : "vs"}</span>
          <span className="ov-side b">
            {shown && r?.b && <b className="ov-die">{r.b.power}</b>}
            <strong>{b?.name ?? (step.fx.targets ? `${step.fx.targets.length} targets` : "")}</strong> {step.fx.pageB && <span className="muted">{step.fx.pageB}</span>}
          </span>
        </div>
      )}
    </div>
  );
}
