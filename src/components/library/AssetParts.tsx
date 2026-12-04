import { Folder } from "lucide-react";
import { Link } from "react-router-dom";
import type { ItemTemplate, NpcTemplate } from "../../../shared/character.ts";
import type { EffectDef } from "../../../shared/effects.ts";
import { ASSET_TYPES, type AssetRow, type AssetSources, type AssetType, assetRows, groupAssets, searchAssets } from "../../../shared/libraryAssets.ts";
import { cleanNpcFolders } from "../../../shared/npcFolders.ts";
import type { TableState } from "../../../shared/types.ts";
import type { VfxDef } from "../../../shared/vfx.ts";
import { useCollection, useDoc } from "../../api.ts";
import { useLibraryCollection } from "../../hiddenLibrary.ts";

/**
 * Loads one type of the GM's assets for the library page. Only the type being looked at is read,
 * so opening the library doesn't re-read every collection in the game.
 */
export function useAssetRows(gameId: string, type: AssetType | undefined): AssetRow[] | undefined {
  const table = useDoc<TableState>(type === "map" ? `games/${gameId}/table/state` : null);
  const characters = useCollection<NpcTemplate>(type === "character" ? `games/${gameId}/enemies` : null);
  const folders = useDoc<{ folders?: unknown }>(type === "character" ? `games/${gameId}/gm/npcFolders` : null);
  // The GM's library page: hidden entries too (shared/hiddenLibrary.ts).
  const items = useLibraryCollection<ItemTemplate>(type === "item" ? gameId : null, "items", true);
  const effects = useLibraryCollection<EffectDef>(type === "effect" ? gameId : null, "effects", true);
  const vfx = useCollection<VfxDef>(type === "vfx" ? `games/${gameId}/vfx` : null);
  if (!type) return undefined;
  const src: AssetSources = {};
  switch (type) {
    case "map":
      if (table.loading) return undefined;
      src.table = table.data;
      break;
    case "character":
      if (!characters || folders.loading) return undefined;
      src.characters = characters;
      src.characterFolders = cleanNpcFolders(folders.data);
      break;
    case "item":
      if (!items) return undefined;
      src.items = items;
      break;
    case "effect":
      if (!effects) return undefined;
      src.effects = effects;
      break;
    case "vfx":
      if (!vfx) return undefined;
      src.vfx = vfx;
      break;
  }
  return assetRows(gameId, type, src);
}

export const assetIcon = (type: AssetType) => ASSET_TYPES.find((t) => t.key === type)?.icon ?? "";

/** One type of asset, grouped by its folders (or kinds), filtered by the search. */
export function AssetList({ rows, search, selected, onSelect }: { rows: AssetRow[]; search: string; selected?: string; onSelect: (id: string) => void }) {
  const shown = searchAssets(rows, search);
  if (!rows.length) return <p className="muted small">None yet.</p>;
  if (!shown.length) return <p className="muted small">Nothing matches.</p>;
  const groups = search.trim() ? [{ group: "", rows: shown }] : groupAssets(shown);
  return (
    <div className="lib-tree">
      {groups.map((g) => (
        <section key={g.group || "-"} className="lib-asset-group">
          {g.group && groups.length > 1 && <h4 className="muted small"><Folder aria-hidden="true" /> {g.group}</h4>}
          <ul className="plain">
            {g.rows.map((r) => (
              <li key={r.id}>
                <div className={"lib-row" + (selected === r.id ? " on" : "")}>
                  <button type="button" className="lib-row-name" aria-current={selected === r.id ? "true" : undefined} onClick={() => onSelect(r.id)}>
                    <span aria-hidden>{assetIcon(r.type)}</span> {r.name}
                    <span className="muted small"> · {r.detail}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** An asset's preview on the library page, with a link to the page that edits it. */
export function AssetPreview({ row }: { row: AssetRow }) {
  const type = ASSET_TYPES.find((t) => t.key === row.type)!;
  return (
    <article className="lib-editor">
      <header className="lib-editor-head">
        <span aria-hidden className="lib-kind-icon">
          {type.icon}
        </span>
        <h2>{row.name}</h2>
      </header>
      <p className="muted">
        {type.label}
        {row.group && row.type !== "item" && row.type !== "effect" ? ` · in ${row.group}` : ""} · {row.detail}
      </p>
      {row.image && <img className={"lib-image" + (row.type === "character" ? " portrait" : "")} src={row.image} alt="" />}
      {row.text && <p className="lib-asset-text">{row.text}</p>}
      <div className="row wrap">
        <Link className="big-button" to={row.href}>
          {row.type === "map" ? "Open in the map editor" : `Edit this ${type.label.toLowerCase()}`}
        </Link>
      </div>
      <p className="muted small">
        {row.type === "map"
          ? "Maps are edited on the GM screen, where they keep their own folders."
          : row.type === "character"
            ? "Characters keep their color-coded folders on the Characters page."
            : "It opens on its own page, where you change it."}
      </p>
    </article>
  );
}
