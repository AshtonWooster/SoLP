// Game Mode: the exits from the map the players are on, as chips above the board, with a button for
// the world map. Click an exit to preview where it goes. Shows nothing on a map with no exits, so
// games without them look as they always did.
import { Globe2 } from "lucide-react";
import { exitName, neighbours } from "../../../shared/worldMap.ts";
import type { TableState } from "../../../shared/types.ts";

export function MapExits({ table, onPreview, onWorld }: { table: TableState; onPreview: (mapId: string) => void; onWorld: () => void }) {
  const { out } = neighbours(table, table.map.id ?? "");
  if (!out.length) return null;
  return (
    <div className="map-exits" role="group" aria-label="Exits from this map">
      <span className="lbl">Exits</span>
      {out.map(({ item, to }) => (
        <button key={item.id} type="button" className="chip" title={`${exitName(item, to.name)}${item.hidden ? " (hidden from players)" : ""}: preview ${to.name}`} onClick={() => onPreview(to.id)}>
          → {to.name}
        </button>
      ))}
      <button type="button" className="chip world-open" onClick={onWorld}>
        <Globe2 aria-hidden="true" /> World
      </button>
    </div>
  );
}
