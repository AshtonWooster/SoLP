// Generator presets: a dungeon recipe saved under a name, kept on this device, shared as a short
// code anyone can paste into their generator. A map made by the generator carries its recipe
// (shared/dungeonRecipe.ts), so a generated map added from the Workshop doubles as a preset too.
// Nothing here is stored on the server.
import { cleanRecipe, type DungeonRecipe } from "./dungeonRecipe.ts";
import type { MapInfo } from "./types.ts";

export interface DungeonPreset {
  name: string;
  recipe: DungeonRecipe;
}

/** Most presets one device keeps. */
export const MAX_PRESETS = 30;
export const PRESET_NAME_MAX = 40;
const CODE_PREFIX = "SOLP-DUNGEON:";

/** A recipe without what belongs to one making of it: its floor number. */
function asPreset(recipe: DungeonRecipe): DungeonRecipe {
  const { floor: _floor, ...rest } = recipe;
  return rest;
}

export function cleanPreset(raw: unknown): DungeonPreset | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const recipe = cleanRecipe(r.recipe);
  const name = String(r.name ?? "").trim().slice(0, PRESET_NAME_MAX);
  return recipe && name ? { name, recipe: asPreset(recipe) } : undefined;
}

/** Saved presets as read back from this device: bad ones dropped, one per name. */
export function cleanPresets(raw: unknown): DungeonPreset[] {
  const out: DungeonPreset[] = [];
  for (const p of Array.isArray(raw) ? raw : []) {
    const c = cleanPreset(p);
    if (c && !out.some((o) => o.name === c.name)) out.push(c);
  }
  return out.slice(0, MAX_PRESETS);
}

/** Saves a preset, replacing one of the same name; the newest is listed first. */
export function savePreset(list: DungeonPreset[], preset: DungeonPreset): DungeonPreset[] {
  const c = cleanPreset(preset);
  if (!c) return list;
  return [c, ...list.filter((p) => p.name !== c.name)].slice(0, MAX_PRESETS);
}

const toBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

/** The code to share a preset with: paste it into anyone's generator. */
export function presetCode(preset: DungeonPreset): string {
  return CODE_PREFIX + toBase64(JSON.stringify({ name: preset.name, recipe: asPreset(preset.recipe) }));
}

/** A pasted code read back; undefined when it isn't one. Spaces and line breaks around it are fine. */
export function readPresetCode(text: string): DungeonPreset | undefined {
  const t = text.replace(/\s+/g, "");
  if (!t.startsWith(CODE_PREFIX)) return undefined;
  try {
    return cleanPreset(JSON.parse(fromBase64(t.slice(CODE_PREFIX.length))));
  } catch {
    return undefined;
  }
}

/** The game's generated maps, as presets: named after the map, each recipe once. */
export function mapPresets(maps: (MapInfo | undefined)[]): DungeonPreset[] {
  const out: DungeonPreset[] = [];
  const seen = new Set<string>();
  for (const m of maps) {
    if (!m?.dungeon) continue;
    const recipe = asPreset(m.dungeon);
    const key = JSON.stringify(recipe);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: m.name.replace(/, floor \d+$/, "").slice(0, PRESET_NAME_MAX) || "Dungeon", recipe });
  }
  return out;
}
