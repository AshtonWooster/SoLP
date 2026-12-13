// The GM's world map: every map in the game as one picture of how they connect. It's worked out on
// the GM's device from the table it already holds, so it costs no Firestore reads or writes and
// saves nothing of its own.
//
// Links come from what the GM already made:
//   - exits: Portals that lead to another map (`thing.map`, shared/mapThings.ts),
//   - dungeon floors: maps the generator made as levels, in the same folder (floor 1 → 2 → 3),
//   - scenes: the order the GM runs them in, when consecutive scenes switch to different maps,
//   - folders: drawn as regions around their maps.
// The layout is automatic and the same every time for the same maps, so nothing needs saving.
import type { MapInfo, MapItem, TableState } from "./types.ts";

export type WorldLinkKind = "exit" | "floor" | "scene";

export interface WorldNode {
  id: string;
  name: string;
  width: number;
  height: number;
  /** The folder it's filed in (shared/mapFolders.ts); missing: the top level. */
  folder?: string;
  /** The players are on it. */
  current: boolean;
  /** A dungeon level: its floor number. */
  floor?: number;
}

export interface WorldLink {
  from: string;
  to: string;
  kind: WorldLinkKind;
  /** The exit's name, or "stairs" / "scene 2 → 3". */
  label?: string;
  /** exit: the pin or asset on `from`, so the editor can open it. */
  itemId?: string;
  /** exit: hidden from players until found. */
  hidden?: boolean;
  /** exit: there's an exit back the other way too (drawn as one line with two arrowheads). */
  twoWay?: boolean;
}

export interface WorldGraph {
  nodes: WorldNode[];
  links: WorldLink[];
}

/** Every map wherever it is, the players' one first, with its id. */
function everyMap(table: TableState): (MapInfo & { id: string })[] {
  const others = Object.values(table.maps ?? {}).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return [{ ...table.map, id: table.map.id ?? "" }, ...others];
}

/** A map's exits: the portals on it that lead to another map. */
export function exitsOf(map: Pick<MapInfo, "id" | "items">): MapItem[] {
  return (map.items ?? []).filter((i) => i.thing?.kind === "portal" && i.thing.map && i.thing.map !== map.id);
}

/** What to call an exit: its name, or where it goes. */
export function exitName(i: MapItem, to?: string): string {
  return i.name?.trim() || (to ? `To ${to}` : "Exit");
}

/** The maps and the links between them. Links to maps that were deleted are left out. */
export function worldGraph(table: TableState): WorldGraph {
  const maps = everyMap(table);
  const ids = new Set(maps.map((m) => m.id));
  const current = table.map.id ?? "";
  const nodes: WorldNode[] = maps.map((m) => {
    const floor = m.dungeon?.floors && m.dungeon.floors > 1 ? m.dungeon.floor : undefined;
    return {
      id: m.id,
      name: m.name,
      width: m.width,
      height: m.height,
      ...(m.folder && table.mapFolders?.[m.folder] ? { folder: m.folder } : {}),
      current: m.id === current,
      ...(floor ? { floor } : {}),
    };
  });

  const links: WorldLink[] = [];
  // Exits, with a pair either way merged into one two-way link.
  const exits = new Map<string, WorldLink>();
  for (const m of maps) {
    for (const i of exitsOf(m)) {
      const to = i.thing!.map!;
      if (!ids.has(to)) continue;
      const back = exits.get(`${to}>${m.id}`);
      if (back) {
        back.twoWay = true;
        continue;
      }
      if (exits.has(`${m.id}>${to}`)) continue;
      exits.set(`${m.id}>${to}`, { from: m.id, to, kind: "exit", label: i.name?.trim() || undefined, itemId: i.id, ...(i.hidden ? { hidden: true } : {}) });
    }
  }
  links.push(...exits.values());

  // Dungeon floors: in each folder, floor n leads down to floor n + 1.
  const levels = new Map<string, WorldNode[]>();
  for (const n of nodes) if (n.floor && n.folder) levels.set(n.folder, [...(levels.get(n.folder) ?? []), n]);
  for (const list of levels.values()) {
    list.sort((a, b) => a.floor! - b.floor!);
    for (let k = 1; k < list.length; k++) {
      if (list[k].floor !== list[k - 1].floor! + 1) continue;
      links.push({ from: list[k - 1].id, to: list[k].id, kind: "floor", label: "stairs" });
    }
  }

  // Scenes, in running order: one map to the next.
  const order = (table.scenes ?? []).map((s, k) => ({ mapId: s.mapId, k })).filter((s): s is { mapId: string; k: number } => !!s.mapId && ids.has(s.mapId));
  const seen = new Set<string>();
  for (let k = 1; k < order.length; k++) {
    const a = order[k - 1];
    const b = order[k];
    if (a.mapId === b.mapId || seen.has(`${a.mapId}>${b.mapId}`)) continue;
    seen.add(`${a.mapId}>${b.mapId}`);
    links.push({ from: a.mapId, to: b.mapId, kind: "scene", label: `scene ${a.k + 1} → ${b.k + 1}` });
  }
  return { nodes, links };
}

/** Steps from one map to every other along exits and floors (either way). Unreachable maps are left out. */
export function stepsFrom(graph: WorldGraph, start: string): Map<string, number> {
  const out = new Map<string, number>([[start, 0]]);
  const next = new Map<string, string[]>();
  for (const l of graph.links) {
    if (l.kind === "scene") continue;
    next.set(l.from, [...(next.get(l.from) ?? []), l.to]);
    next.set(l.to, [...(next.get(l.to) ?? []), l.from]);
  }
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    for (const n of next.get(at) ?? []) {
      if (out.has(n)) continue;
      out.set(n, out.get(at)! + 1);
      queue.push(n);
    }
  }
  return out;
}

/** A map's neighbours: where its exits go, and the maps whose exits lead to it. */
export function neighbours(table: TableState, mapId: string): { out: { item: MapItem; to: MapInfo & { id: string } }[]; in: (MapInfo & { id: string })[] } {
  const maps = everyMap(table);
  const byId = new Map(maps.map((m) => [m.id, m]));
  const here = byId.get(mapId);
  const out = here ? exitsOf(here).flatMap((item) => (byId.has(item.thing!.map!) ? [{ item, to: byId.get(item.thing!.map!)! }] : [])) : [];
  const into = maps.filter((m) => m.id !== mapId && exitsOf(m).some((i) => i.thing!.map === mapId));
  return { out, in: into };
}

// ---- Layout ----

/** A map card's size, in layout units (pixels at 100%). */
export const CARD_W = 168;
export const CARD_H = 132;
const GAP_X = 120;
const GAP_Y = 64;
const PAD = 26;
const REGION_GAP = 46;
/** Regions wrap onto a new row past this width. */
const ROW_MAX = 1500;

export interface WorldRegion {
  /** The folder's id; "" for maps at the top level. */
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A dungeon's levels. */
  dungeon: boolean;
}

export interface WorldLayout {
  /** Where each linked map's card goes (top-left corner). */
  spots: Record<string, { x: number; y: number }>;
  regions: WorldRegion[];
  /** Maps that no exit, floor, scene or folder ties in: listed apart, not drawn. */
  loose: string[];
  width: number;
  height: number;
}

/**
 * Where everything goes. Each folder is a region; maps at the top level that are linked share one
 * more. Inside a region, maps are laid out in columns by how many steps they are from its first map
 * (the players' map when it's there), so a chain of exits reads left to right.
 */
export function worldLayout(graph: WorldGraph, folders: TableState["mapFolders"] = {}): WorldLayout {
  const linked = new Set(graph.links.flatMap((l) => [l.from, l.to]));
  const groups = new Map<string, WorldNode[]>();
  const loose: string[] = [];
  for (const n of graph.nodes) {
    if (!n.folder && !linked.has(n.id)) {
      loose.push(n.id);
      continue;
    }
    const key = n.folder ?? "";
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  // The players' region first, then folders by name, then the top level.
  const keys = [...groups.keys()].sort((a, b) => {
    const cur = (k: string) => (groups.get(k)!.some((n) => n.current) ? 0 : 1);
    return cur(a) - cur(b) || (a === "" ? 1 : 0) - (b === "" ? 1 : 0) || (folders?.[a]?.name ?? "").localeCompare(folders?.[b]?.name ?? "") || a.localeCompare(b);
  });

  const spots: WorldLayout["spots"] = {};
  const regions: WorldRegion[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let width = 0;
  for (const key of keys) {
    const members = groups.get(key)!;
    const inside = new Set(members.map((n) => n.id));
    const sub: WorldGraph = { nodes: members, links: graph.links.filter((l) => l.kind !== "scene" && inside.has(l.from) && inside.has(l.to)) };
    // Columns by steps from a start; a map no link reaches starts a new chain below.
    const col = new Map<string, number>();
    const pending = [...members].sort((a, b) => (a.current ? -1 : b.current ? 1 : 0) || (a.floor ?? 0) - (b.floor ?? 0));
    for (const n of pending) {
      if (col.has(n.id)) continue;
      for (const [id, steps] of stepsFrom(sub, n.id)) if (!col.has(id)) col.set(id, steps);
    }
    const columns: string[][] = [];
    for (const n of pending) (columns[col.get(n.id)!] ??= []).push(n.id);
    const rows = Math.max(...columns.map((c) => c?.length ?? 0));
    const w = PAD * 2 + columns.length * CARD_W + (columns.length - 1) * GAP_X;
    const h = PAD * 2 + rows * CARD_H + (rows - 1) * GAP_Y;
    if (x > 0 && x + w > ROW_MAX) {
      x = 0;
      y += rowH + REGION_GAP;
      rowH = 0;
    }
    columns.forEach((ids, c) =>
      ids.forEach((id, r) => {
        // A shorter column sits centred against the tallest one.
        const offset = ((rows - ids.length) * (CARD_H + GAP_Y)) / 2;
        spots[id] = { x: x + PAD + c * (CARD_W + GAP_X), y: y + PAD + offset + r * (CARD_H + GAP_Y) };
      }),
    );
    regions.push({ id: key, name: key ? (folders?.[key]?.name ?? "Folder") : "Other maps", x, y, w, h, dungeon: members.some((n) => n.floor) });
    x += w + REGION_GAP;
    width = Math.max(width, x - REGION_GAP);
    rowH = Math.max(rowH, h);
  }
  return { spots, regions, loose, width, height: keys.length ? y + rowH : 0 };
}
