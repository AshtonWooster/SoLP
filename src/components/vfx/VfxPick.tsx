import { Link } from "react-router-dom";
import { cleanVfx, type VfxDef } from "../../../shared/vfx.ts";
import { kindOf } from "../../../shared/vfxStudio.ts";
import { useVfxLibrary } from "./useVfx.ts";

/**
 * Picks one VFX from the game's library (a Weapon's, an item's or a map's weather). Reads the VFX
 * library once while it's shown; nothing when there's no game. `want` puts VFX of these kinds first.
 */
export function VfxPick({ gameId, label, value, onChange, want = [], filter, hint, isGm = true }: { gameId: string | null | undefined; label: string; value?: string; onChange: (id: string | undefined) => void; want?: VfxDef["kind"][]; filter?: (d: VfxDef) => boolean; hint?: string; isGm?: boolean }) {
  const library = useVfxLibrary(gameId || null);
  if (!gameId || !library) return null;
  const list = Object.entries(library)
    .map(([id, d]) => [id, cleanVfx(d)] as const)
    .filter(([id, d]) => id === value || !filter || filter(d))
    .sort((a, b) => Number(want.includes(kindOf(b[1]))) - Number(want.includes(kindOf(a[1]))) || a[1].name.localeCompare(b[1].name));
  return (
    <label className="field vfx-pick">
      <span>{label}</span>
      <select aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">None</option>
        {value && !library[value] && <option value={value}>(deleted)</option>}
        {list.map(([id, d]) => (
          <option key={id} value={id}>
            {d.name || "Unnamed"}
            {d.perHit ? " (Attack set)" : ""}
          </option>
        ))}
      </select>
      {hint && <span className="muted small">{hint}</span>}
      {isGm && (
        <Link className="small" to={`/games/${gameId}/vfx`}>
          {list.length ? "VFX Studio" : "Make a VFX"}
        </Link>
      )}
    </label>
  );
}
