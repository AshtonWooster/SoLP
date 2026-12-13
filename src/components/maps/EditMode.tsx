import { Globe2, Map as MapIcon } from "lucide-react";
import { useState } from "react";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { ToolbarMenu } from "../RailMenu.tsx";
import { MapEditor } from "./MapEditor.tsx";
import { MapList, MapPreview, NewMapForm } from "./MapsList.tsx";
import { UvttImport } from "./UvttImport.tsx";
import { DungeonButton, DungeonDialog } from "./DungeonGenerator.tsx";
import { WorldMap } from "./WorldMap.tsx";

/** The map being edited: the one asked for if it still exists, else the map the players are on. */
export function editingMapId(table: TableState, wanted: string | null | undefined): string {
  return wanted && (wanted === table.map.id || table.maps?.[wanted]) ? wanted : (table.map.id ?? "");
}

/**
 * The map editor with its Maps menu at the top of the rail: GM screen's Edit Mode, and the Map
 * editor page opened from the game page. Picking a map opens its preview, from where the GM edits
 * it or moves the players there.
 */
export function MapWorkspace({
  gameId,
  table,
  act,
  mapId,
  onMapId,
  onEditToken,
  standalone,
}: {
  gameId: string;
  table: TableState;
  act: (a: TableAction) => boolean;
  /** The map asked for (?map=); falls back to the players' map. */
  mapId: string | null;
  onMapId: (mapId: string) => void;
  /** Open a token's stats (GM screen only: back to Game Mode with it selected). */
  onEditToken?: (tokenId: string) => void;
  /** The standalone Map editor: the game isn't running, so players see changes when it next opens. */
  standalone?: boolean;
}) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [dungeon, setDungeon] = useState(false);
  const [world, setWorld] = useState(false);
  const editing = editingMapId(table, mapId);
  const onTable = editing === table.map.id;
  const banner = (
    <div className={"me-banner" + (onTable ? " live" : "")}>
      {onTable ? (
        <span>
          <strong>Players are on this map.</strong>{" "}
          {standalone ? "They'll see your changes when the game next opens, except anything hidden." : "They see your changes as you make them, except anything hidden."}
        </span>
      ) : (
        <>
          <span>
            Players are on <strong>{table.map.name}</strong>. You're getting <strong>{table.maps?.[editing]?.name}</strong> ready; they can't see it until you move them.
          </span>
          <button className="big-button" onClick={() => setPreviewId(editing)}>
            Move players here…
          </button>
        </>
      )}
    </div>
  );
  const mapsMenu = (
    <ToolbarMenu
      icon={MapIcon}
      title="Maps"
      label={
        <>
          Maps{" "}
          <span className="muted small toolbar-map-name" title={table.maps?.[editing]?.name ?? table.map.name}>
            · {table.maps?.[editing]?.name ?? table.map.name}
          </span>
        </>
      }
      wide
    >
      {(close) => (
        <div className="gm-maps-list">
          <button type="button" className="world-open" onClick={() => (setWorld(true), close())}>
            <Globe2 aria-hidden="true" /> World map
          </button>
          <MapList
            table={table}
            editingId={editing}
            act={act}
            onPick={(id) => {
              setPreviewId(id);
              close();
            }}
          />
          <NewMapForm
            act={act}
            onCreated={(id) => {
              onMapId(id);
              close();
            }}
          />
          <UvttImport
            gameId={gameId}
            act={act}
            onCreated={(id) => {
              onMapId(id);
              close();
            }}
          />
          <DungeonButton onOpen={() => (setDungeon(true), close())} />
        </div>
      )}
    </ToolbarMenu>
  );
  return (
    <>
      <MapEditor gameId={gameId} table={table} mapId={editing} act={act} onEditToken={onEditToken} railStart={mapsMenu} banner={banner} />
      {dungeon && (
        <DungeonDialog
          gameId={gameId}
          table={table}
          act={act}
          onClose={() => setDungeon(false)}
          onCreated={(id) => {
            setDungeon(false);
            onMapId(id);
          }}
        />
      )}
      {world && (
        <WorldMap
          table={table}
          mode="edit"
          act={act}
          onClose={() => setWorld(false)}
          onPreview={(id) => setPreviewId(id)}
          onEdit={(id) => {
            onMapId(id);
            setWorld(false);
          }}
        />
      )}
      {previewId && (
        <MapPreview
          table={table}
          mapId={previewId}
          act={act}
          onClose={() => setPreviewId(null)}
          onEdit={() => {
            onMapId(previewId);
            setPreviewId(null);
          }}
        />
      )}
    </>
  );
}
