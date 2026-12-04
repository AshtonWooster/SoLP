// How a generated map was made (its recipe), kept on the map so the GM can make it again, and how
// a recipe sent by a client is cleaned. Kept apart from dungeonStock.ts so maps.ts can use it.
import { cleanDungeonOptions, type DungeonOptions, type PropPlace } from "./dungeon.ts";

export interface RoomTheme {
  name: string;
  tableId?: string;
  /** Props (indexes into the recipe's props) it scatters; missing or empty: all of them. */
  props?: number[];
  /** Its own floor look (a DUNGEON_LOOKS key); missing: the map's. */
  floor?: string;
}

/** The generator's built-in looks (drawn in src/components/maps/dungeonPaint.ts). */
export const DUNGEON_LOOKS = ["stone", "wood", "cave", "blueprint", "marble", "dirt"] as const;
export type DungeonLook = (typeof DUNGEON_LOOKS)[number];

/** How sharp the picture is: the longest side in pixels (bigger looks better and costs more storage). */
export const PICTURE_SIZES = { small: 2048, medium: 3072, large: 4096 } as const;
export type PictureSize = keyof typeof PICTURE_SIZES;

/** A prop the GM picked from their asset library, and where in a room it goes. */
export interface RecipeProp {
  url: string;
  name: string;
  place: PropPlace;
}

/** How a generated map was made: kept on the map so it can be made again. */
export interface DungeonRecipe {
  options: DungeonOptions;
  style: string;
  props?: RecipeProp[];
  perRoom?: number;
  themes?: RoomTheme[];
  /** Share of doors (0 to 1) that are secret. */
  secretDoors?: number;
  /** Hidden traps in the corridors. */
  traps?: number;
  /** Room 1 is the entrance: the party arrives there and its fog is lifted. */
  entrance?: boolean;
  /** Which floor this is (1 = top) of how many, for maps made as levels. */
  floor?: number;
  floors?: number;
  /** 0 to 1: rubble, stains, moss and cobwebs painted into the picture. */
  detail?: number;
  /** The picture's size; missing: large (as before). */
  size?: PictureSize;
}

export const MAX_THEMES = 6;
export const MAX_TRAPS = 12;
export const MAX_FLOORS = 4;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const fraction = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 100) / 100)) : 0;
};
const whole = (v: unknown, lo: number, hi: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
};

/** A recipe as saved or sent, cleaned; undefined when it isn't one. */
export function cleanRecipe(raw: unknown): DungeonRecipe | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (!r.options || typeof r.options !== "object") return undefined;
  const out: DungeonRecipe = { options: cleanDungeonOptions(r.options as Partial<DungeonOptions>), style: look(r.style) ?? "stone" };
  const props = (Array.isArray(r.props) ? r.props : [])
    .filter((p): p is RecipeProp => !!p && typeof p.url === "string" && /^https?:\/\//.test(p.url))
    .slice(0, 8)
    .map((p) => ({ url: p.url.slice(0, 2000), name: String(p.name ?? "").slice(0, 60), place: (["wall", "corner", "centre"] as const).find((k) => k === p.place) ?? ("any" as const) }));
  if (props.length) {
    out.props = props;
    out.perRoom = whole(r.perRoom, 1, 8);
  }
  const themes = (Array.isArray(r.themes) ? r.themes : [])
    .filter((t) => t && typeof t === "object")
    .slice(0, MAX_THEMES)
    .map((t: Record<string, unknown>) => ({
      name: String(t.name ?? "").trim().slice(0, 40) || "Room",
      ...(typeof t.tableId === "string" && ID_RE.test(t.tableId) ? { tableId: t.tableId } : {}),
      ...(look(t.floor) ? { floor: look(t.floor) } : {}),
      ...(Array.isArray(t.props) && t.props.length ? { props: [...new Set(t.props.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < props.length))] } : {}),
    }));
  if (themes.length) out.themes = themes;
  if (fraction(r.secretDoors)) out.secretDoors = fraction(r.secretDoors);
  if (whole(r.traps, 0, MAX_TRAPS)) out.traps = whole(r.traps, 0, MAX_TRAPS);
  if (r.entrance === true) out.entrance = true;
  const floors = whole(r.floors, 1, MAX_FLOORS);
  if (floors > 1) {
    out.floors = floors;
    out.floor = whole(r.floor, 1, floors);
  }
  if (fraction(r.detail)) out.detail = fraction(r.detail);
  if (r.size === "small" || r.size === "medium") out.size = r.size;
  return out;
}

const look = (v: unknown): DungeonLook | undefined => DUNGEON_LOOKS.find((k) => k === v);

