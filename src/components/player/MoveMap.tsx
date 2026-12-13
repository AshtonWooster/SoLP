import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUp, ArrowUpLeft, ArrowUpRight, type LucideIcon } from "lucide-react";
import type { TableAction, TableState, Token } from "../../../shared/types.ts";
import { reachableTiles } from "../../../shared/engine.ts";
import { Grid } from "../Grid.tsx";
import { MapView } from "../maps/MapView.tsx";
import { Portrait } from "./CombatViews.tsx";
import { Overlay } from "./Overlay.tsx";
import { padSteps } from "./movePad.ts";
import { useT } from "../../i18n/index.ts";

const ARROWS: Record<string, { Icon: LucideIcon; key: string }> = {
  "-1,-1": { Icon: ArrowUpLeft, key: "move.dir.upLeft" },
  "0,-1": { Icon: ArrowUp, key: "move.dir.up" },
  "1,-1": { Icon: ArrowUpRight, key: "move.dir.upRight" },
  "-1,0": { Icon: ArrowLeft, key: "move.dir.left" },
  "1,0": { Icon: ArrowRight, key: "move.dir.right" },
  "-1,1": { Icon: ArrowDownLeft, key: "move.dir.downLeft" },
  "0,1": { Icon: ArrowDown, key: "move.dir.down" },
  "1,1": { Icon: ArrowDownRight, key: "move.dir.downRight" },
};

/**
 * Moving from the phone: eight arrows around your character, one tile a tap. A map on a phone is too
 * small to aim at, and the board shows where everyone is. On your turn in combat only the steps your
 * Movement reaches light up. The map (fog and all) is still a tap away for players without a board.
 */
export function MoveMap({
  table,
  mine,
  myTurn,
  activeId,
  act,
  onClose,
  walls,
  pings,
  emotes,
  onPing,
}: {
  table: TableState;
  mine: Token;
  /** It's this player's turn during Combat Actions. */
  myTurn: boolean;
  /** Whose turn it is, lit on the map. */
  activeId?: string;
  act: (action: TableAction) => Promise<boolean>;
  onClose: () => void;
  /** The Game setting "Walls block movement": the lit tiles are the ones reachable around walls. */
  walls?: boolean;
  /** Map pings showing now, and pinging a spot (a long press on the map). */
  pings?: import("../../../shared/pings.ts").Ping[];
  /** Emotes floating over tokens now. */
  emotes?: import("../../../shared/emotes.ts").Emote[];
  onPing?: (x: number, y: number) => void;
}) {
  const combat = table.combat;
  const [busy, setBusy] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const reachable = useMemo(() => (combat && myTurn ? reachableTiles(table, mine, combat.movementLeft, { walls }) : undefined), [table, mine, combat, myTurn, walls]);
  const canMove = !combat || myTurn;
  const t = useT();
  const steps = useMemo(() => padSteps(table, mine, reachable ?? (combat ? new Set() : undefined)), [table, mine, reachable, combat]);
  const hint = !canMove ? t("move.onYourTurn") : combat ? t("move.leftPad", { n: combat.movementLeft }) : t("move.tapArrow");
  const go = (x: number, y: number) => {
    if (!canMove || busy) return;
    setBusy(true);
    void act(combat ? { type: "turnMove", x, y } : { type: "move", tokenId: mine.id, x, y }).finally(() => setBusy(false));
  };
  return (
    <Overlay title={t("move.title")} onClose={onClose}>
      <p className="muted small move-hint" role="status">
        {hint}
      </p>
      <div className="move-pad" role="group" aria-label={t("move.arrows")}>
        {steps.map((s, i) => {
          const { Icon, key } = ARROWS[`${s.dx},${s.dy}`];
          return (
            <Fragment key={key}>
              {i === 4 && (
                <span className="move-pad-me" aria-hidden="true">
                  <Portrait token={mine} size={56} />
                </span>
              )}
              <button type="button" className="move-pad-arrow" aria-label={t(key)} disabled={!canMove || busy || !s.ok} onClick={() => go(s.x, s.y)}>
                <Icon aria-hidden="true" />
              </button>
            </Fragment>
          );
        })}
      </div>
      <button type="button" className="link small move-map-toggle" aria-expanded={showMap} onClick={() => setShowMap((v) => !v)}>
        {showMap ? t("move.hideMap") : t("move.showMap")}
      </button>
      {showMap && (
        <div className="move-map">
          <MapView key={table.map.id ?? ""}>
            <Grid
              state={table}
              selectedId={mine.id}
              activeId={activeId}
              reachable={reachable}
              fog="players"
              pings={pings}
              emotes={emotes}
              onPing={onPing}
              onTokenClick={() => {}}
              onCellClick={(x, y) => {
                if (combat && !reachable?.has(`${x},${y}`)) return;
                go(x, y);
              }}
            />
          </MapView>
          {onPing && <p className="muted small move-ping-hint">{t("move.pingHint")}</p>}
        </div>
      )}
    </Overlay>
  );
}
