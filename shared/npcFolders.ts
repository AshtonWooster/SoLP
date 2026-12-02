// Folders for the GM's characters (the Characters page), so a long list can be sorted and color
// coded: "Smoke War", "District 23 Fixers"… One level, no nesting. A character remembers its folder
// in `folder`; one with no folder, or whose folder is gone, sits at the top level.
//
// The folders live in games/{gameId}/gm/npcFolders, which only the GM can read, like the characters.
// These are pure helpers: the Characters page saves what they return.
import type { NpcTemplate } from "./character.ts";

export interface NpcFolder {
  name: string;
  /** "#rrggbb": the folder's stripe in the list, and its characters' edge. */
  color: string;
}

export type NpcFolders = Record<string, NpcFolder>;

/** Most folders one game can have. */
export const MAX_NPC_FOLDERS = 100;

/** Colors a new folder takes in turn; the GM can pick any other. */
export const NPC_FOLDER_COLORS = ["#d9534f", "#e0a43a", "#5cb85c", "#4fb3bf", "#5b7fd6", "#9b6bd6", "#d66ba8", "#a3968a"];

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

export function cleanFolderName(name: unknown, fallback = "New folder"): string {
  return String(name ?? "").trim().slice(0, 60) || fallback;
}

export const cleanFolderColor = (color: unknown, fallback = NPC_FOLDER_COLORS[0]): string =>
  typeof color === "string" && COLOR_RE.test(color) ? color.toLowerCase() : fallback;

/** The saved folders with anything malformed left out. */
export function cleanNpcFolders(raw: unknown): NpcFolders {
  const out: NpcFolders = {};
  const src = raw && typeof raw === "object" ? (raw as { folders?: unknown }).folders : undefined;
  if (!src || typeof src !== "object") return out;
  for (const [id, f] of Object.entries(src as Record<string, unknown>)) {
    if (!ID_RE.test(id) || !f || typeof f !== "object") continue;
    const r = f as Record<string, unknown>;
    out[id] = { name: cleanFolderName(r.name), color: cleanFolderColor(r.color) };
    if (Object.keys(out).length >= MAX_NPC_FOLDERS) break;
  }
  return out;
}

/** A new folder, colored with the next color of the palette. Throws when the game has too many. */
export function addNpcFolder(folders: NpcFolders, id: string, name?: string): NpcFolders {
  const n = Object.keys(folders).length;
  if (n >= MAX_NPC_FOLDERS) throw new Error(`A game can have up to ${MAX_NPC_FOLDERS} folders.`);
  if (!ID_RE.test(id) || folders[id]) throw new Error("That folder already exists.");
  return { ...folders, [id]: { name: cleanFolderName(name), color: NPC_FOLDER_COLORS[n % NPC_FOLDER_COLORS.length] } };
}

/** Rename and/or recolor a folder. A blank name or a bad color keeps the old one. */
export function editNpcFolder(folders: NpcFolders, id: string, change: { name?: unknown; color?: unknown }): NpcFolders {
  const f = folders[id];
  if (!f) return folders;
  return {
    ...folders,
    [id]: {
      name: change.name === undefined ? f.name : cleanFolderName(change.name, f.name),
      color: change.color === undefined ? f.color : cleanFolderColor(change.color, f.color),
    },
  };
}

/** Delete a folder. Its characters go back to the top level (see `inFolder`): no character is deleted with it. */
export function removeNpcFolder(folders: NpcFolders, id: string): NpcFolders {
  const { [id]: _gone, ...rest } = folders;
  return rest;
}

/** The folder a character is in, or undefined when it's at the top level. */
export function inFolder(t: Pick<NpcTemplate, "folder">, folders: NpcFolders): string | undefined {
  return t.folder && folders[t.folder] ? t.folder : undefined;
}

export interface NpcFolderGroup<T> {
  id: string;
  folder: NpcFolder;
  items: T[];
}

/**
 * Characters sorted into folders (by folder name) and the ones at the top level, each keeping the
 * order they came in. Empty folders are listed too, so the GM can drag characters into them.
 */
export function groupNpcs<T>(list: T[], folders: NpcFolders, folderOf: (item: T) => string | undefined) {
  const groups: NpcFolderGroup<T>[] = Object.entries(folders)
    .map(([id, folder]) => ({ id, folder, items: [] as T[] }))
    .sort((a, b) => a.folder.name.localeCompare(b.folder.name) || a.id.localeCompare(b.id));
  const byId = new Map(groups.map((g) => [g.id, g]));
  const loose: T[] = [];
  for (const item of list) {
    const id = folderOf(item);
    const g = id ? byId.get(id) : undefined;
    if (g) g.items.push(item);
    else loose.push(item);
  }
  return { folders: groups, loose };
}
