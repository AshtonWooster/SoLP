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
import { t, useT } from "../i18n/index.ts";

type Joined = { status: "joining" } | { status: "off"; message: string } | { status: "ok"; uid: string; gameId: string };

export function Watch() {
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  const overlay = params.get("overlay") === "1";
  const [joined, setJoined] = useState<Joined>({ status: "joining" });
  useT();

  useEffect(() => {
    let live = true;
    (async () => {
      if (!isWatchCode(code)) return setJoined({ status: "off", message: t("watch.notALink") });
      try {
        const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
        const gameId = await registerWatcher(user.uid, code);
        if (!live) return;
        setJoined(gameId ? { status: "ok", uid: user.uid, gameId } : { status: "off", message: t("watch.off") });
      } catch {
        if (live) setJoined({ status: "off", message: t("watch.failed") });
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

  if (joined.status === "joining") return <p className={overlay ? "sr-only" : "center muted watch-msg"}>{t("watch.opening")}</p>;
  if (joined.status === "off") return overlay ? null : <p className="center watch-msg">{joined.message}</p>;
  return <Watching gameId={joined.gameId} uid={joined.uid} overlay={overlay} />;
}

function Watching({ gameId, uid, overlay }: { gameId: string; uid: string; overlay: boolean }) {
  const { snapshot } = useClient(gameId, uid, "board");
  const { step, table } = useClashPlayback(snapshot.table);
  const speed = useSpeedRollPlayback(snapshot.table);
  useT();
  if (!table) {
    if (overlay) return null;
    return (
      <main className="center watch-msg">
        <p className="muted">{snapshot.status === "closed" ? snapshot.message : t("watch.waiting")}</p>
      </main>
    );
  }
  if (overlay) return <StreamOverlay table={table} step={step} />;
  const combat = table.combat;
  return (
    <main className="board watch-board">
      <header className="board-header">
        <h2>{table.map.name}</h2>
        <span className="chip static">{t("watch.watching")}</span>
        <ConnectionBadge status={snapshot.status} />
        {combat && <span className="muted">{t("common.round", { n: combat.round })}</span>}
      </header>
      <div className={combat ? "board-layout" : ""}>
        <div className="board-map">
          <MapView key={table.map.id ?? ""}>
            <Grid state={table} activeId={combat ? activeToken(table)?.id : undefined} fx={step} speed={speed} fog="players" pings={snapshot.pings} emotes={snapshot.emotes} />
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
function Bars({ token: tk }: { token: Token }) {
  return (
    <span className="ov-bars">
      {!withheld(tk, "hp") && (
        <span className="ov-bar hp" title={`${t("common.health")} ${tk.resources.hp}/${tk.resources.maxHp}`}>
          <span style={{ width: `${pct(tk.resources.hp, tk.resources.maxHp)}%` }} />
          <em>{tk.resources.hp}</em>
        </span>
      )}
      {!withheld(tk, "stagger") && (
        <span className="ov-bar stagger" title={`${t("common.stagger")} ${tk.resources.stagger}/${tk.resources.maxStagger}`}>
          <span style={{ width: `${pct(tk.resources.stagger, tk.resources.maxStagger)}%` }} />
          <em>{tk.resources.stagger}</em>
        </span>
      )}
    </span>
  );
}

/** The stream overlay: turn order with bars down the left, the Clash playing along the bottom. */
function StreamOverlay({ table, step }: { table: TableState; step: FxStep | null }) {
  const c = table.combat;
  const order = (c?.order ?? []).map((e) => table.tokens[e.tokenId]).filter((x): x is Token => !!x);
  const fighters = order.length ? order : Object.values(table.tokens).filter((x) => x.side === "player");
  const r = step ? step.fx.rounds[step.round] : undefined;
  const a = step ? table.tokens[step.fx.a] : undefined;
  const b = step ? table.tokens[step.fx.b] : undefined;
  const shown = step && step.stage !== "intro" && step.stage !== "roll";
  useT();
  return (
    <div className="stream-overlay">
      <ol className="ov-order" aria-label={c ? t("common.round", { n: c.round }) : t("watch.party")}>
        {c && <li className="ov-round">{t("common.round", { n: c.round })}</li>}
        {fighters.map((x) => (
          <li key={x.id} className={`ov-row ${x.side}` + (c && c.order[c.turn]?.tokenId === x.id ? " current" : "") + (x.status?.knockedOut ? " ko" : "")}>
            <span className="ov-face" style={{ background: x.portrait ? `center / cover url("${x.portrait}"), ${x.color}` : x.color }} />
            <span className="ov-name">{x.name}</span>
            <Bars token={x} />
          </li>
        ))}
      </ol>
      {step && a && (
        <div className="ov-clash" role="status">
          <span className="ov-side a">
            <strong>{a.name}</strong> <span className="muted">{step.fx.pageA}</span>
            {shown && r?.a && <b className="ov-die">{r.a.power}</b>}
          </span>
          <span className="ov-vs">{step.fx.pageB ? t("watch.clash") : t("watch.vs")}</span>
          <span className="ov-side b">
            {shown && r?.b && <b className="ov-die">{r.b.power}</b>}
            <strong>{b?.name ?? (step.fx.targets ? t("watch.targets", { n: step.fx.targets.length }) : "")}</strong> {step.fx.pageB && <span className="muted">{step.fx.pageB}</span>}
          </span>
        </div>
      )}
    </div>
  );
}
