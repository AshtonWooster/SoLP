// Every asset the GM has made for a game, listed together on the Campaign library page: maps,
// characters, items, equipment (Weapons and Armor), Pages, effects and VFX, beside the library's own documents and files. Each keeps
// living where it always has (the saved table, the enemies, items, effects and vfx collections) and
// keeps its own folders (map folders, character folders); the library only lists them, previews
// them and links to the editor that changes them. Nothing here is shown to players.
import type { ItemTemplate, NpcTemplate } from "./character.ts";
import type { LibraryEquipment } from "./equipmentLibrary.ts";
import type { LibraryPage } from "./pageLibrary.ts";
import { EFFECT_KINDS, type EffectDef } from "./effects.ts";
import type { NpcFolders } from "./npcFolders.ts";
import { ITEM_KINDS } from "./ruleset.ts";
import type { TableState } from "./types.ts";
import type { VfxDef } from "./vfx.ts";

export type AssetType = "map" | "character" | "item" | "equipment" | "page" | "effect" | "vfx";

export const ASSET_TYPES: { key: AssetType; label: string; plural: string; icon: string }[] = [
  { key: "map", label: "Map", plural: "Maps", icon: "🗺" },
  { key: "character", label: "Character", plural: "Characters", icon: "👤" },
  { key: "item", label: "Item", plural: "Items", icon: "🎒" },
  { key: "equipment", label: "Weapon or Armor", plural: "Weapons & Armor", icon: "🛡" },
  { key: "page", label: "Page", plural: "Pages", icon: "🃏" },
  { key: "effect", label: "Effect", plural: "Effects", icon: "✨" },
  { key: "vfx", label: "VFX", plural: "VFX", icon: "🔥" },
];

export interface AssetRow {
  type: AssetType;
  id: string;
  name: string;
  /** The folder it's filed in where it lives ("" = none); effects use their kind instead. */
  group: string;
  /** One line under its name: a map's size, a character's side and Rank, an item's kind. */
  detail: string;
  /** A picture to preview: a map's background, a character's portrait, an item's art. */
  image?: string;
  /** Longer words to read and search: a character's notes, an item's or effect's description. */
  text?: string;
  /** The page that edits it, with it open. */
  href: string;
}

export interface AssetSources {
  table?: TableState;
  characters?: Record<string, NpcTemplate>;
  characterFolders?: NpcFolders;
  items?: Record<string, ItemTemplate>;
  effects?: Record<string, EffectDef>;
  vfx?: Record<string, VfxDef>;
  /** The Equipment library's own Weapons and Armor (not the ones on characters). */
  equipment?: Record<string, LibraryEquipment>;
  /** The Page library. */
  pages?: Record<string, LibraryPage>;
}

const enc = encodeURIComponent;

/** Where each kind of asset is edited, opened on that asset. */
export function assetHref(gameId: string, type: AssetType, id: string, effectKind?: string): string {
  const g = `/games/${enc(gameId)}`;
  switch (type) {
    case "map":
      return `${g}/maps?map=${enc(id)}`;
    case "character":
      return `${g}/npcs?open=${enc(id)}`;
    case "item":
      return `${g}/items?open=${enc(id)}`;
    case "effect":
      return `${g}/effects?kind=${enc(effectKind ?? "status")}&open=${enc(id)}`;
    case "vfx":
      return `${g}/vfx?open=${enc(id)}`;
    case "equipment":
      return `${g}/equipment?open=${enc(`lib:${id}`)}`;
    case "page":
      return `${g}/pages?open=${enc(id)}`;
  }
}

const SIDE_LABEL: Record<string, string> = { enemy: "Enemy", ally: "Ally", neutral: "Neutral" };

/** Every asset of one type, sorted by group then name. */
export function assetRows(gameId: string, type: AssetType, src: AssetSources): AssetRow[] {
  const rows: AssetRow[] = [];
  switch (type) {
    case "map": {
      const t = src.table;
      if (!t) break;
      const maps = [t.map, ...Object.values(t.maps ?? {})];
      for (const m of maps) {
        const id = m.id ?? "";
        const onTable = m === t.map;
        rows.push({
          type,
          id,
          name: m.name || "Unnamed map",
          group: (m.folder && t.mapFolders?.[m.folder]?.name) || "",
          detail: `${m.width} × ${m.height} tiles${onTable ? " · players are here" : ""}`,
          ...(m.background ? { image: m.background } : {}),
          href: assetHref(gameId, type, id),
        });
      }
      break;
    }
    case "character":
      for (const [id, c] of Object.entries(src.characters ?? {})) {
        rows.push({
          type,
          id,
          name: c.name?.trim() || "Unnamed character",
          group: (c.folder && src.characterFolders?.[c.folder]?.name) || "",
          detail: `${SIDE_LABEL[c.side] ?? "Enemy"} · Rank ${c.rank ?? "?"}`,
          ...(c.portrait ? { image: c.portrait } : {}),
          ...(c.notes ? { text: c.notes } : {}),
          href: assetHref(gameId, type, id),
        });
      }
      break;
    case "item":
      for (const [id, it] of Object.entries(src.items ?? {})) {
        rows.push({
          type,
          id,
          name: it.name?.trim() || "Unnamed item",
          group: ITEM_KINDS.find((k) => k.value === it.kind)?.label ?? "Item",
          detail: [ITEM_KINDS.find((k) => k.value === it.kind)?.label ?? "Item", it.stacking && it.kind !== "trinket" ? "stacking" : "", it.pending ? "waiting for approval" : ""].filter(Boolean).join(" · "),
          ...(it.image ? { image: it.image } : {}),
          ...(it.description ? { text: it.description } : {}),
          href: assetHref(gameId, type, id),
        });
      }
      break;
    case "effect":
      for (const [id, e] of Object.entries(src.effects ?? {})) {
        const kind = EFFECT_KINDS.find((k) => k.value === e.kind);
        rows.push({
          type,
          id,
          name: e.name?.trim() || "Unnamed effect",
          group: kind?.plural ?? "Effects",
          detail: kind?.label ?? "Effect",
          ...(e.note ? { text: e.note } : {}),
          href: assetHref(gameId, type, id, e.kind),
        });
      }
      break;
    case "equipment":
      for (const [id, e] of Object.entries(src.equipment ?? {})) {
        const weapon = e.kind === "weapon";
        rows.push({
          type,
          id,
          name: e.name?.trim() || (weapon ? "Unnamed weapon" : "Unnamed armor"),
          group: weapon ? "Weapons" : "Armor",
          detail: [weapon ? "Weapon" : "Armor", typeof e.rank === "number" ? `Rank ${e.rank}` : "", `${e.pages?.length ?? 0} Page${e.pages?.length === 1 ? "" : "s"}`].filter(Boolean).join(" · "),
          ...(e.description ? { text: e.description } : {}),
          href: assetHref(gameId, type, id),
        });
      }
      break;
    case "page":
      for (const [id, p] of Object.entries(src.pages ?? {})) {
        rows.push({
          type,
          id,
          name: p.name?.trim() || "Unnamed Page",
          group: p.kind === "special" ? "Special Pages" : "Basic Pages",
          detail: `${p.kind === "special" ? "Special" : "Basic"} · ${p.cost ?? 0} Light · ${p.dice?.length ?? 0} ${p.dice?.length === 1 ? "die" : "dice"}`,
          ...(p.image ? { image: p.image } : {}),
          ...(p.effect ? { text: p.effect } : {}),
          href: assetHref(gameId, type, id),
        });
      }
      break;
    case "vfx":
      for (const [id, v] of Object.entries(src.vfx ?? {})) {
        rows.push({
          type,
          id,
          name: v.name?.trim() || "Unnamed VFX",
          group: "",
          detail: `${v.layers?.length ?? 0} layer${v.layers?.length === 1 ? "" : "s"} · on ${v.statuses?.length ?? 0} status effect${v.statuses?.length === 1 ? "" : "s"}`,
          href: assetHref(gameId, type, id),
        });
      }
      break;
  }
  return rows.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
}

/** Rows grouped by their folder or kind, ungrouped ones last. */
export function groupAssets(rows: AssetRow[]): { group: string; rows: AssetRow[] }[] {
  const groups = new Map<string, AssetRow[]>();
  for (const r of rows) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
  return [...groups.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b))).map(([group, rows]) => ({ group, rows }));
}

/** Assets whose name, detail, group or text has every word of the query, names first. */
export function searchAssets(rows: AssetRow[], query: string): AssetRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows
    .map((r) => {
      const name = r.name.toLowerCase();
      const rest = `${r.detail} ${r.group} ${r.text ?? ""}`.toLowerCase();
      return { r, ok: words.every((w) => name.includes(w) || rest.includes(w)), score: words.filter((w) => name.includes(w)).length };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name))
    .map((x) => x.r);
}
