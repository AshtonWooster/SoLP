import { useMemo } from "react";
import { cleanVfx, directVfxKey, statusVfxOn, vfxByStatus, type VfxDef } from "../../../shared/vfx.ts";

/** Where a map item's VFX (or a Page's own) is filed in the map's VFX lookup. */
export const mapVfxKey = directVfxKey;
import type { GameDoc } from "../../../shared/types.ts";
import { useCollection } from "../../api.ts";
import type { VfxByStatus } from "./VfxView.tsx";

/** The game's VFX library, by id. Pass null to skip loading it. */
export function useVfxLibrary(gameId: string | null): Record<string, VfxDef> | undefined {
  return useCollection<VfxDef>(gameId ? `games/${gameId}/vfx` : null);
}

/**
 * The game's VFX by the status Effect they play on, for the map. Status effect VFX are always on now,
 * so every map screen loads them: one read when the game has none.
 */
export function useStatusVfx(gameId: string, game: GameDoc | undefined): VfxByStatus | undefined {
  const library = useVfxLibrary(gameId && statusVfxOn(game) ? gameId : null);
  return useMemo(() => {
    if (!library) return undefined;
    // Every VFX is also filed under "map:<id>", for map items that loop one (shared/mapZones.ts).
    const out = vfxByStatus(library);
    for (const [id, def] of Object.entries(library)) out.set(mapVfxKey(id), [{ id, def: cleanVfx(def) }]);
    return out;
  }, [library]);
}
