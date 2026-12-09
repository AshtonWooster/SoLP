// The map editor's "Effects" section for a picked asset or pin: a VFX from the game's VFX library
// looping on it, and a sound loop heard near it (shared/mapZones.ts).
import { Lightbulb, Sparkles, Volume2 } from "lucide-react";
import { RangeInput } from "../RangeInput.tsx";
import { MAX_LIGHT_RADIUS } from "../../../shared/lighting.ts";
import { useEffect, useState } from "react";
import { MAX_SOUND_RADIUS, type MapSound } from "../../../shared/mapZones.ts";
import type { MapItem } from "../../../shared/types.ts";
import { useVfxLibrary } from "../vfx/useVfx.ts";

export function ItemEffects({ gameId, item, onChange }: { gameId: string; item: MapItem; onChange: (patch: Partial<MapItem>) => void }) {
  const [open, setOpen] = useState(!!(item.vfx || item.sound || item.light));
  // The VFX library loads only once the section is open.
  const library = useVfxLibrary(open ? gameId : null);
  const [url, setUrl] = useState(item.sound?.url ?? "");
  useEffect(() => setUrl(item.sound?.url ?? ""), [item.sound?.url]);
  const sound: MapSound = item.sound ?? { url: "", radius: 4, volume: 0.6 };
  // Values that survive the trip to the table: an empty one clears it.
  const setSound = (patch: Partial<MapSound>) => onChange({ sound: { ...sound, ...patch } });
  const vfxList = Object.entries(library ?? {}).sort((a, b) => (a[1].name ?? "").localeCompare(b[1].name ?? ""));
  return (
    <details className="me-section item-effects" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <h4>Effects</h4>
      </summary>
      <label className="inline">
        <Sparkles aria-hidden="true" className="inline-icon" /> VFX
        <select aria-label="VFX on it" value={item.vfx ?? ""} onChange={(e) => onChange({ vfx: e.target.value })}>
          <option value="">{library === undefined ? "Loading…" : "None"}</option>
          {vfxList.map(([id, v]) => (
            <option key={id} value={id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      {library && vfxList.length === 0 && <p className="muted small">Make a VFX (flames, a glow) in the VFX library to loop it here.</p>}
      <label className="stamp-field">
        <span>
          <Volume2 aria-hidden="true" className="inline-icon" /> Sound loop
        </span>
        <input
          type="url"
          aria-label="Sound link"
          placeholder="https://… (an audio file)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => url !== (item.sound?.url ?? "") && setSound({ url: url.trim() })}
        />
      </label>
      {item.sound && (
        <div className="row wrap">
          <label className="inline small">
            Heard within
            <input type="number" min={1} max={MAX_SOUND_RADIUS} aria-label="Heard within, tiles" value={sound.radius} onChange={(e) => setSound({ radius: Math.max(1, Math.min(MAX_SOUND_RADIUS, Math.round(Number(e.target.value) || 1))) })} />
            tiles
          </label>
          <label className="stamp-field">
            <span className="small">Volume {Math.round(sound.volume * 100)}%</span>
            <RangeInput min={0} max={1} step={0.05} aria-label="Sound volume" value={sound.volume} onChange={(e) => setSound({ volume: Number(e.target.value) })} />
          </label>
        </div>
      )}
      <p className="muted small">The sound plays, louder closer, on screens that play the game's sound when a player's character is near.</p>
      <div className="row wrap">
        <label className="inline small" title="A torch or brazier: on a dark map, players see what it lights (Lighting in Game settings)">
          <Lightbulb aria-hidden="true" className="inline-icon" /> Light
          <input type="number" min={0} max={MAX_LIGHT_RADIUS} aria-label="Light, tiles" value={item.light?.radius ?? 0} onChange={(e) => onChange({ light: { radius: Math.max(0, Math.min(MAX_LIGHT_RADIUS, Math.round(Number(e.target.value) || 0))), ...(item.light?.color ? { color: item.light.color } : {}) } })} />
          tiles
        </label>
        {item.light && <input type="color" aria-label="Light color" value={item.light.color ?? "#ffb347"} onChange={(e) => onChange({ light: { ...item.light!, color: e.target.value } })} />}
      </div>
    </details>
  );
}
