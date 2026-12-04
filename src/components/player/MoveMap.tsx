import { useMemo, useState } from "react";
import type { TableAction, TableState, Token } from "../../../shared/types.ts";
import { reachableTiles } from "../../../shared/engine.ts";
import { Grid } from "../Grid.tsx";
import { MapView } from "../maps/MapView.tsx";
import { RulerButton, RulerDraw } from "../maps/Areas.tsx";
import { Overlay } from "./Overlay.tsx";
import { useT } from "../../i18n/index.ts";

/**
 * Moving from the phone, for players without the board in front of them: the table's map as players
 * see it (fog and all). On your turn the tiles you can reach light up; outside combat, tap any tile.
 * Pinch to zoom, the same as on the board.
 */
export function MoveMap({
  table,
  mine,
  myTurn,
  activeId,
  act,
  onClose,
  walls,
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
}) {
  const combat = table.combat;
  const [busy, setBusy] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const reachable = useMemo(() => (combat && myTurn ? reachableTiles(table, mine, combat.movementLeft, { walls }) : undefined), [table, mine, combat, myTurn, walls]);
  const canMove = !combat || myTurn;
  const t = useT();
  const hint = !canMove ? t("move.onYourTurn") : combat ? t("move.left", { n: combat.movementLeft }) : t("move.tapTile");
  return (
    <Overlay title={t("move.title")} onClose={onClose}>
      <p className="muted small move-hint row" role="status">
        {measuring ? t("ruler.hint") : hint}
        <RulerButton on={measuring} onChange={setMeasuring} />
      </p>
      <div className="move-map">
        <MapView key={table.map.id ?? ""}>
          <Grid
            state={table}
            selectedId={mine.id}
            activeId={activeId}
            reachable={reachable}
            fog="players"
            onTokenClick={() => {}}
            onCellClick={(x, y) => {
              if (!canMove || busy) return;
              if (combat && !reachable?.has(`${x},${y}`)) return;
              setBusy(true);
              void act(combat ? { type: "turnMove", x, y } : { type: "move", tokenId: mine.id, x, y }).finally(() => setBusy(false));
            }}
          >
            {measuring && <RulerDraw map={table.map} />}
          </Grid>
        </MapView>
      </div>
    </Overlay>
  );
}
