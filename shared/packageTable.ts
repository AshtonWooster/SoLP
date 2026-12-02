// The table's part of a package import (shared/packages.ts): maps, scenes and playlists. The GM
// screen hosts the table, so an import leaves these in games/{id}/inbox and the host merges them
// with this action, the same way whether the GM screen was open at the time or opens later.
import { ActionError, log } from "./core.ts";
import { cleanImportedMap } from "./maps.ts";
import type { TableParts } from "./packages.ts";
import { MAX_SCENES, saveScene } from "./scenes.ts";
import { cleanPlaylist, DEFAULT_VOLUME } from "./sound.ts";
import type { TableState } from "./types.ts";

/** Most playlists a table keeps (its soundboard). */
const MAX_PLAYLISTS = 60;

export function importTableParts(table: TableState, raw: unknown, from?: unknown): boolean {
  const parts = (raw && typeof raw === "object" ? raw : {}) as TableParts;
  const n = { map: 0, scene: 0, playlist: 0 };
  for (const m of Array.isArray(parts.maps) ? parts.maps : []) {
    const map = cleanImportedMap(m);
    if (!map || map.id === table.map.id) continue;
    (table.maps ??= {})[map.id] = { ...map, tokens: table.maps[map.id]?.tokens ?? {}, positions: table.maps[map.id]?.positions ?? {} };
    n.map++;
  }
  for (const s of Array.isArray(parts.scenes) ? parts.scenes : []) {
    if ((table.scenes?.length ?? 0) >= MAX_SCENES && !table.scenes?.some((x) => x.id === (s as { id?: string })?.id)) break;
    saveScene(table, s);
    n.scene++;
  }
  const lists = (Array.isArray(parts.playlists) ? parts.playlists : []).map(cleanPlaylist).filter((p) => !!p);
  if (lists.length) {
    const sound = (table.sound ??= { volume: { ...DEFAULT_VOLUME } });
    const have = (sound.playlists ??= []);
    for (const p of lists) {
      const at = have.findIndex((x) => x.id === p!.id);
      if (at >= 0) have[at] = p!;
      else if (have.length < MAX_PLAYLISTS) have.push(p!);
      else throw new ActionError(`A table holds ${MAX_PLAYLISTS} playlists.`);
      n.playlist++;
    }
  }
  const said = Object.entries(n).filter(([, c]) => c).map(([k, c]) => `${c} ${k}${c === 1 ? "" : "s"}`);
  if (!said.length) return false;
  log(table, `GM imported ${typeof from === "string" && from ? from.slice(0, 80) : "a package"}: ${said.join(", ")}.`);
  return true;
}
