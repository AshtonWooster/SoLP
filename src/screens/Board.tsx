import { NOT_MEMBER } from "../../shared/usability.ts";
import { isWhyLine } from "../../shared/why.ts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { RoundCard } from "../motion/RoundCard.tsx";
import { BoardChat } from "../components/ChatPanel.tsx";
import { RoundSummaryCard } from "../components/RoundSummary.tsx";
import type { Character } from "../../shared/character.ts";
import { tokenGear } from "../../shared/tokenPreview.ts";
import { ammoSwitchedFromInventory, rangedPagesUseAmmo, wallsBlockMovementOn, type GameDoc, type TableAction } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { TokenPopup } from "../components/TokenPopup.tsx";
import { activeToken, reachableTiles } from "../../shared/engine.ts";
import { isMassAttack } from "../../shared/ruleset.ts";
import { useT } from "../i18n/index.ts";
import { aimTargets, Grid } from "../components/Grid.tsx";
import { MapView } from "../components/maps/MapView.tsx";
import { RulerButton, RulerDraw } from "../components/maps/Areas.tsx";
import { ReplayPlayer } from "../components/ReplayPlayer.tsx";
import { useClashPlayback } from "../components/ClashFx.tsx";
import { useSpeedRollPlayback } from "../components/SpeedRollFx.tsx";
import { useStoryRollPlayback } from "../components/StoryRollFx.tsx";
import { TurnOrder } from "../components/TurnOrder.tsx";
import { ConnectionBadge } from "../components/Status.tsx";
import { TableError } from "../components/TableError.tsx";
import { Waiting } from "../components/Waiting.tsx";
import { useClient } from "../net/hooks.ts";
import { useStatusVfx } from "../components/vfx/useVfx.ts";
import { cinematicMs, studioOptions, useVfxById } from "../components/vfx/StudioFx.tsx";
import { DEFAULT_VOLUME } from "../../shared/sound.ts";
import { TrackerStrip } from "../components/clocks/Clocks.tsx";
import { SoundPlayer } from "../components/sound/SoundParts.tsx";
import { MapSounds } from "../components/sound/MapSounds.tsx";
import { TableRollCard } from "../components/library/RollTableParts.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { usePrefs } from "../prefs.ts";

/**
 * The shared table display, usually on a big screen; any member can open it. In combat it shows
 * slotted Pages as arrows. Whoever's turn it is can tap their glowing token to move, and while
 * they're aiming a Page (picked on their phone), tap a lit token to target it.
 */
export function Board() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const t = useT();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const isMember = !!user && !!game.data?.members[user.id];
  const { snapshot, client } = useClient(id, isMember ? user.id : undefined, "board");
  const [moving, setMoving] = useState(false);
  // The ruler (shared/areas.ts): this screen only.
  const [measuring, setMeasuring] = useState(false);
  // The last combat, while it plays back (shared/replay.ts).
  const [replaying, setReplaying] = useState<string | null>(null);
  useEffect(() => {
    if (snapshot.replay) setReplaying(snapshot.replay.id);
  }, [snapshot.replay?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopReplay = useCallback(() => setReplaying(null), []);
  // Outside combat: the token picked up to move anywhere (your own, or any on the GM's account).
  const [carrying, setCarrying] = useState<string | null>(null);
  const [error, setError] = useState("");
  // The token tapped to see its character (when the tap does nothing else).
  const [peekId, setPeekId] = useState<string | null>(null);
  const characters = useCollection<Character>(isMember ? `games/${id}/characters` : null);
  // Damage from a clash shows once its die has played on the board.
  // Status effect VFX, when they're on in Game settings.
  const vfx = useStatusVfx(isMember ? id : "", game.data);
  const vfxById = useVfxById(vfx);
  const prefs = usePrefs();
  const studio = studioOptions(game.data, prefs, snapshot.table?.sound?.volume.effects ?? DEFAULT_VOLUME.effects);
  const { step: fx, table } = useClashPlayback(snapshot.table, { introMs: (f) => cinematicMs(f, snapshot.table, vfxById, !!studio.cinematics) });
  const speed = useSpeedRollPlayback(snapshot.table);
  const story = useStoryRollPlayback(snapshot.table);
  const active = table ? activeToken(table) : undefined;
  const combat = table?.combat;
  // Players take their turns at the board; the GM runs enemies from the GM screen.
  const playerTurn = active?.side === "player" && combat?.phase === "actions" ? active : undefined;
  // The GM's account can act for whoever's turn it is; a player only for themselves.
  const mayAct = !!playerTurn && (isGm || playerTurn.ownerId === user?.id);
  const reachable = useMemo(
    () => (moving && mayAct && playerTurn && table && combat ? reachableTiles(table, playerTurn, combat.movementLeft, { walls: wallsBlockMovementOn(game.data) }) : undefined),
    [moving, mayAct, playerTurn, table, combat, game.data],
  );
  // A new turn (or the end of combat) clears any half-finished move.
  useEffect(() => {
    setMoving(false);
    setError("");
  }, [active?.id, combat?.round]);

  if (game.error) return <TableError error={game.error} gameId={id} />;
  if (game.loading) return <PageLoader />;
  if (!isMember) return <TableError error={NOT_MEMBER} gameId={id} />;
  if (!table || snapshot.status === "closed") return <Waiting snapshot={snapshot} gameId={id} view="board" onRetry={() => client?.retryNow()} />;

  const send = (action: TableAction) =>
    client?.act(action).then(
      () => setError(""),
      (e: Error) => setError(e.message),
    );
  const aim = combat?.aim;
  const aimedPage = aim && combat && (combat.pages[aim.pageId] ?? table.tokens[aim.tokenId]?.pages?.find((p) => p.id === aim.pageId));
  const aiming = !!aim && mayAct && aim.tokenId === playerTurn?.id;
  const mass = !!aimedPage && isMassAttack(aimedPage.type);
  const { targetable } = aimTargets(table);
  // "Why?" breakdowns are for the GM screen and phones; the big screen keeps to what happened.
  const recent = table.log.filter((l) => !isWhyLine(l)).slice(-8);
  const peek = peekId ? table.tokens[peekId] : undefined;

  return (
    <main className="board">
      <RoundCard round={combat?.round} />
      <RoundSummaryCard table={snapshot.table} view="board" />
      <header className="board-header">
        <h2>{table.map.name}</h2>
        <ConnectionBadge status={snapshot.status} />
        {combat && (
          <span className="muted">
            {t("common.round", { n: combat.round })} · {t(`phase.${combat.phase}`)}
          </span>
        )}
        {!combat && <span className="muted small">{measuring ? t("ruler.hint") : carrying ? t("board.tapToMove") : t("board.tapTokenThenTile")}</span>}
        <RulerButton className="board-ruler" on={measuring} onChange={setMeasuring} />
      </header>
      {replaying && snapshot.replay?.id === replaying && <ReplayPlayer replay={snapshot.replay.replay} onDone={stopReplay} />}
      <TrackerStrip table={table} offset={snapshot.hostOffset} className="board-trackers" />
      <SoundPlayer sound={snapshot.table?.sound} offset={snapshot.hostOffset} />
      <MapSounds map={table.map} listeners={Object.values(table.tokens).filter((t) => t.side === "player")} />
      <div className={combat ? "board-layout" : ""}>
        <div className="board-map">
          <MapView key={table.map.id ?? ""}>
            <Grid
              state={table}
              pings={snapshot.pings}
              emotes={snapshot.emotes}
              onPing={(x, y) => client?.ping(x, y)}
              activeId={active?.id}
              selectedId={moving ? playerTurn?.id : carrying}
              reachable={reachable}
              fx={fx}
              speed={speed}
              story={story}
              vfx={vfx}
              studio={studio}
              fog="players"
              onTokenClick={(tk) => {
                if (aiming && targetable.has(tk.id)) {
                  // A player's Ranged Page asks which Ammo to load, which only their phone knows (their inventory).
                  if (!mass && !isGm && aimedPage?.type === "ranged" && rangedPagesUseAmmo(game.data) && !ammoSwitchedFromInventory(game.data)) {
                    setError(t("board.pickOnPhone"));
                    return;
                  }
                  send(mass ? { type: "aimTarget", tokenId: tk.id } : { type: "slot", targets: [tk.id] });
                  return;
                }
                if (mayAct && playerTurn && tk.id === playerTurn.id) return setMoving((m) => !m);
                if (!combat && (isGm || tk.ownerId === user?.id)) return setCarrying((c) => (c === tk.id ? null : tk.id));
                setPeekId((p) => (p === tk.id ? null : tk.id));
              }}
              onCellClick={(x, y) => {
                if (!combat && carrying) {
                  send({ type: "move", tokenId: carrying, x, y });
                  return setCarrying(null);
                }
                if (!reachable?.has(`${x},${y}`)) return setMoving(false);
                send({ type: "turnMove", x, y })?.then(() => setMoving(false));
              }}
            >
              {measuring && <RulerDraw map={table.map} />}
            </Grid>
          </MapView>
          <TableRollCard table={table} />
          <BoardChat lines={table.chat} offset={snapshot.hostOffset} />
          {peek && (
            <TokenPopup
              key={peek.id}
              token={peek}
              // Players see their party's gear; a GM character's only what the GM shows (shared/secrets.ts).
              gear={tokenGear(peek, peek.side === "player" && peek.ownerId ? characters?.[peek.ownerId] : undefined)}
              teams={table}
              onClose={() => setPeekId(null)}
            />
          )}
        </div>
        {combat && (
          <aside className="board-side">
            <div className="board-turn">
              {/* No one active: it's the turn of someone under the fog. */}
              <strong>{active ? t("play.theirTurn", { name: active.name }) : t("play.someoneElsesTurn")}</strong>
              {aim && aimedPage ? (
                <>
                  <span>
                    {t("board.isUsing", { name: table.tokens[aim.tokenId]?.name ?? "", page: aimedPage.name })}{" "}
                    {aiming ? (mass ? t("board.tapTargets") : t("board.tapTarget")) : ""}
                  </span>
                  {aiming && <button onClick={() => send({ type: "clearAim" })}>{t("common.cancel")}</button>}
                  {aiming && mass && (
                    <button className="big-button" disabled={aim.targets.length === 0} onClick={() => send({ type: "slot" })}>
                      {t("play.useOnTargets", { n: aim.targets.length })}
                    </button>
                  )}
                </>
              ) : playerTurn ? (
                <span className="muted">
                  {mayAct
                    ? `${moving ? t("board.tapLitTile") : t("board.tapGlowing")} ${t("board.pickOnYourPhone")}`
                    : t("board.pickAndMove")}{" "}
                  {t("board.movementLeft", { n: combat.movementLeft })}
                </span>
              ) : (
                active && <span className="muted">{t("board.gmTakesTurn")}</span>
              )}
              {mayAct && !aim && (
                <button className="big-button" onClick={() => send({ type: "endTurn" })}>
                  {t("board.endTurnOf", { name: playerTurn!.name })}
                </button>
              )}
              {error && <span className="error">{error}</span>}
            </div>
            <TurnOrder table={table} speed={speed} />
            <ol className="combat-log">
              {recent.map((line, i) => (
                <li key={`${table.log.length}-${i}`} className={line.startsWith(" ") ? "detail" : ""}>
                  {line.trim()}
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
    </main>
  );
}
