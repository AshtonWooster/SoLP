// Scenes: one saved preset that changes several things at once. A scene can switch the map (the
// players follow), cover or clear its fog, start a music playlist and an ambience loop, show a
// library entry as a popup, place a prepared encounter (and start combat), and show some clocks.
// Scenes live in the table next to the maps, in the GM's running order for the session, and point
// at everything by id, so editing a map or playlist changes every scene that uses it.
//
// Playing one is a single host action (playScene in shared/engine.ts). Parts that are gone (a deleted
// map, playlist or entry) are skipped, and the GM is told which. The step before can be undone once:
// the host keeps what the scene changed in memory only, so undo is gone after a reload, and nothing
// extra is saved to Firestore.
import { ActionError } from "./core.ts";
import { newId } from "./id.ts";
import type { TableState } from "./types.ts";

export type SceneFog = "cover" | "clear";

export interface Scene {
  id: string;
  name: string;
  /** A heading the GM groups scenes under ("Act 1", "The Warehouse"). */
  group?: string;
  /** Switch to this map (players' characters travel to it). */
  mapId?: string;
  fog?: SceneFog;
  /** Playlists (table.sound.playlists) to start on each layer. */
  music?: string;
  ambience?: string;
  /** Stop what's playing on a layer the scene doesn't set. */
  silence?: boolean;
  /** A library entry to show players as a popup. */
  entryId?: string;
  /** A prepared encounter (library entry) to place. */
  encounterId?: string;
  startCombat?: boolean;
  /** Clocks to show players (the rest keep their setting). */
  clocks?: string[];
  /** The GM's notes for running it. */
  notes?: string;
}

/** What the GM's screen sees of the last scene played: its name, and parts that were skipped. */
export interface SceneLast {
  sceneId: string;
  name: string;
  at: number;
  warnings?: string[];
  /** This tab can still undo it (the snapshot is in the host's memory). */
  canUndo?: boolean;
}

export const MAX_SCENES = 60;
export const SCENE_NOTES_MAX = 2000;

const idOf = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : undefined);
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function cleanScene(raw: unknown): Scene {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const clocks = (Array.isArray(r.clocks) ? r.clocks : []).map(idOf).filter((x): x is string => !!x).slice(0, 20);
  const notes = String(r.notes ?? "").slice(0, SCENE_NOTES_MAX);
  const out: Scene = { id: idOf(r.id) ?? newId(), name: text(r.name, 60) || "New scene" };
  const group = text(r.group, 40);
  if (group) out.group = group;
  for (const k of ["mapId", "music", "ambience", "entryId", "encounterId"] as const) {
    const v = idOf(r[k]);
    if (v) out[k] = v;
  }
  if (r.fog === "cover" || r.fog === "clear") out.fog = r.fog;
  if (r.silence === true) out.silence = true;
  if (r.startCombat === true && out.encounterId) out.startCombat = true;
  if (clocks.length) out.clocks = clocks;
  if (notes.trim()) out.notes = notes;
  return out;
}

export function saveScene(table: TableState, raw: unknown): Scene {
  const scene = cleanScene(raw);
  const list = (table.scenes ??= []);
  const at = list.findIndex((s) => s.id === scene.id);
  if (at >= 0) list[at] = scene;
  else {
    if (list.length >= MAX_SCENES) throw new ActionError(`A table holds ${MAX_SCENES} scenes.`);
    list.push(scene);
  }
  return scene;
}

export function removeScene(table: TableState, id: unknown): boolean {
  const before = table.scenes?.length ?? 0;
  table.scenes = (table.scenes ?? []).filter((s) => s.id !== id);
  if (!table.scenes.length) delete table.scenes;
  if (table.sceneAt === id) delete table.sceneAt;
  return (table.scenes?.length ?? 0) !== before;
}

/** Moves a scene in the running order. */
export function moveScene(table: TableState, id: unknown, to: unknown): boolean {
  const list = table.scenes ?? [];
  const from = list.findIndex((s) => s.id === id);
  if (from < 0) throw new ActionError("Scene not found.");
  const dest = Math.max(0, Math.min(list.length - 1, Math.round(Number(to) || 0)));
  if (dest === from) return false;
  const [s] = list.splice(from, 1);
  list.splice(dest, 0, s);
  return true;
}

/** The scene after the one played last, in the running order (the first, if none has been played). */
export function nextScene(table: TableState): Scene | undefined {
  const list = table.scenes ?? [];
  const at = list.findIndex((s) => s.id === table.sceneAt);
  return list[at + 1];
}

/** The id of the map on the table now. */
function mapNow(table: TableState): string {
  return table.map.id ?? "";
}

/**
 * What playing a scene will change, in words, for the GM's preview; and what it will skip.
 * `names` looks up library entries' names (undefined: gone).
 */
export function scenePreview(scene: Scene, table: TableState, names: (id: string) => string | undefined): { changes: string[]; warnings: string[] } {
  const changes: string[] = [];
  const warnings: string[] = [];
  if (scene.mapId) {
    const map = scene.mapId === mapNow(table) ? table.map : table.maps?.[scene.mapId];
    if (!map) warnings.push("Its map was deleted: the map stays as it is.");
    else if (scene.mapId === mapNow(table)) changes.push(`Stays on ${map.name}.`);
    else if (table.combat) warnings.push(`Combat is running, so it can't move to ${map.name}.`);
    else changes.push(`Moves everyone to ${map.name}.`);
  }
  if (scene.fog) changes.push(scene.fog === "cover" ? "Covers the map in fog." : "Clears the fog.");
  const lists = table.sound?.playlists ?? [];
  for (const layer of ["music", "ambience"] as const) {
    const id = scene[layer];
    if (!id) {
      if (scene.silence && table.sound?.[layer]) changes.push(`Stops the ${layer}.`);
      continue;
    }
    const p = lists.find((x) => x.id === id);
    if (!p || !p.tracks.length) warnings.push(`Its ${layer} playlist is gone or empty.`);
    else changes.push(`Plays ${p.name} (${layer}).`);
  }
  if (scene.entryId) {
    const n = names(scene.entryId);
    if (n === undefined) warnings.push("Its library entry was deleted: no popup.");
    else changes.push(`Shows players ${n}.`);
  }
  if (scene.encounterId) {
    const n = names(scene.encounterId);
    if (n === undefined) warnings.push("Its encounter was deleted.");
    else if (scene.startCombat && table.combat) warnings.push(`Combat is running: ${n} joins it instead of starting a new one.`);
    else changes.push(`Places ${n}${scene.startCombat ? " and starts combat" : ""}.`);
  }
  if (scene.clocks?.length) {
    const found = scene.clocks.map((id) => table.clocks?.find((c) => c.id === id)).filter((c) => !!c);
    if (found.length) changes.push(`Shows ${found.map((c) => c!.name).join(", ")}.`);
    if (found.length < scene.clocks.length) warnings.push(`${scene.clocks.length - found.length} of its clocks ${scene.clocks.length - found.length === 1 ? "was" : "were"} deleted.`);
  }
  if (!changes.length && !warnings.length) warnings.push("It doesn't change anything yet.");
  return { changes, warnings };
}

/** A scene from how the table is now: its map, fog, playlists playing and shown clocks. */
export function sceneFromTable(table: TableState, name: string): Scene {
  const fog = table.map.fog?.covered ? "cover" : undefined;
  return cleanScene({
    name,
    mapId: mapNow(table),
    ...(fog ? { fog } : {}),
    music: table.sound?.music?.playlistId,
    ambience: table.sound?.ambience?.playlistId,
    clocks: (table.clocks ?? []).filter((c) => c.shown).map((c) => c.id),
  });
}

// ---- Undo: what a scene changed, kept in the host's memory ----

type Snapshot = Pick<TableState, "map" | "maps" | "tokens" | "combat" | "clocks" | "popups" | "encounter" | "sceneAt"> & { music?: unknown; ambience?: unknown };
const undos = new WeakMap<TableState, { sceneId: string; before: Snapshot }>();

export function takeSnapshot(table: TableState, sceneId: string): void {
  const before = structuredClone({
    map: table.map,
    maps: table.maps,
    tokens: table.tokens,
    combat: table.combat,
    clocks: table.clocks,
    popups: table.popups,
    encounter: table.encounter,
    sceneAt: table.sceneAt,
    music: table.sound?.music,
    ambience: table.sound?.ambience,
  });
  undos.set(table, { sceneId, before });
}

/** Puts back what the last scene changed (once). */
export function undoScene(table: TableState): string {
  const u = undos.get(table);
  const last = table.sceneLast;
  if (!u || !last || u.sceneId !== last.sceneId) {
    if (last) delete last.canUndo;
    throw new ActionError("There's nothing to undo here: undo works once, until the GM screen reloads.");
  }
  undos.delete(table);
  const b = u.before;
  for (const k of ["map", "maps", "tokens", "combat", "clocks", "popups", "encounter", "sceneAt"] as const) {
    if (b[k] === undefined) delete table[k];
    else (table as unknown as Record<string, unknown>)[k] = b[k];
  }
  if (table.sound) {
    for (const layer of ["music", "ambience"] as const) {
      if (b[layer] === undefined) delete table.sound[layer];
      else table.sound[layer] = b[layer] as NonNullable<TableState["sound"]>["music"];
    }
  }
  delete table.sceneLast;
  return last.name;
}

/** Players get none of the GM's scenes. */
export function scenesForPlayers(table: TableState): void {
  delete table.scenes;
  delete table.sceneAt;
  delete table.sceneLast;
}
