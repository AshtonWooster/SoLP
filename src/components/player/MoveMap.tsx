import { useMemo, useState } from "react";
import type { TableAction, TableState, Token } from "../../../shared/types.ts";
import { reachableTiles } from "../../../shared/engine.ts";
import { Grid } from "../Grid.tsx";
import { MapView } from "../maps/MapView.tsx";
import { RulerButton, RulerDraw } from "../maps/Areas.tsx";
import { Overlay } from "./Overlay.tsx";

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
  const hint = !canMove
    ? "You can move on your turn."
    : combat
      ? `${combat.movementLeft} Movement left. Tap a lit tile to move there.`
      : "Tap a tile to move there.";
  return (
    <Overlay title="Move" onClose={onClose}>
      <p className="muted small move-hint row" role="status">
        {measuring ? "Press on a tile and drag to another to measure." : hint}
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
