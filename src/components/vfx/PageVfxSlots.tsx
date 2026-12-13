import { RangeInput } from "../RangeInput.tsx";
import { Sparkles, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { Dice, Page } from "../../../shared/character.ts";
import { MAX_PAGE_VFX } from "../../../shared/ruleset.ts";
import { cleanVfx } from "../../../shared/vfx.ts";
import { useLibrary } from "../effects/library.tsx";
import { useVfxLibrary } from "./useVfx.ts";

/**
 * VFX slotted on a Page itself, up to MAX_PAGE_VFX: each plays once when the Page is used, on its user
 * or on the target (the VFX's own "Plays on" setting). Picked from the game's VFX library; Dice effects
 * on the Page play their own VFX as well.
 */
export function PageVfxSlots({ page, onChange }: { page: Page; onChange: (p: Page) => void }) {
  const lib = useLibrary();
  const library = useVfxLibrary(lib?.gameId || null);
  if (!lib || !library) return null;
  const ids = page.vfxIds ?? [];
  const set = (next: string[]) => {
    const { vfxIds: _old, ...rest } = page;
    onChange(next.length ? { ...rest, vfxIds: next } : rest);
  };
  const others = Object.entries(library)
    .filter(([id]) => !ids.includes(id))
    .map(([id, d]) => [id, cleanVfx(d)] as const)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  return (
    <div className="die-effects page-vfx" aria-label="VFX when used">
      <span className="muted small page-effects-label">VFX</span>
      {ids.map((id) => {
        const def = library[id] ? cleanVfx(library[id]) : undefined;
        return (
          <span key={id} className="chip static vfx-chip" title={def ? undefined : "Deleted from the VFX library"}>
            <Sparkles aria-hidden="true" />
            {def?.name || (def ? "Unnamed" : "(deleted)")}
            {def && <span className="muted">&nbsp;· {def.target === "them" ? "on the target" : "on the user"}</span>}
            <button type="button" className="link" aria-label={`Remove ${def?.name ?? "VFX"} from this Page`} onClick={() => set(ids.filter((x) => x !== id))}>
              <X aria-hidden="true" />
            </button>
          </span>
        );
      })}
      {ids.length < MAX_PAGE_VFX && others.length > 0 && (
        <div className="library-pick row wrap">
          <select
            aria-label="Add a VFX to this Page"
            className="piece add"
            value=""
            onChange={(e) => e.target.value && set([...ids, e.target.value])}
          >
            <option value="">{ids.length ? "+ Another VFX…" : "+ Play a VFX when used…"}</option>
            {others.map(([id, d]) => (
              <option key={id} value={id}>
                {d.name || "Unnamed"} ({d.target === "them" ? "on the target" : "on the user"})
              </option>
            ))}
          </select>
        </div>
      )}
      {ids.length > 0 && (
        <label className="row small page-vfx-hue" title="Shifts the colors of this Page's VFX, so one look serves many Pages">
          Recolor
          <RangeInput
            aria-label="Recolor this Page's VFX"
            min={-180}
            max={180}
            step={10}
            value={page.vfxHue ?? 0}
            onChange={(e) => {
              const { vfxHue: _old, ...rest } = page;
              const hue = Number(e.target.value);
              onChange(hue ? { ...rest, vfxHue: hue } : rest);
            }}
          />
          <span className="muted">{page.vfxHue ? `${page.vfxHue > 0 ? "+" : ""}${page.vfxHue}°` : "Off"}</span>
        </label>
      )}
      {lib.isGm && (
        <Link className="small" to={`/games/${lib.gameId}/vfx`}>
          {Object.keys(library).length ? "VFX Studio" : "Make a VFX"}
        </Link>
      )}
    </div>
  );
}

/**
 * A VFX on one die of a Page: it plays as that die lands, in place of the Page's Attack set look for
 * it. An Attack set plays its look for the die's kind; any other VFX plays whole.
 */
export function DieVfxPick({ dice, onChange }: { dice: Dice; onChange: (d: Dice) => void }) {
  const lib = useLibrary();
  const library = useVfxLibrary(lib?.gameId || null);
  if (!lib || !library || (!dice.vfxId && !Object.keys(library).length)) return null;
  const set = (id: string) => {
    const { vfxId: _old, ...rest } = dice;
    onChange(id ? { ...rest, vfxId: id } : rest);
  };
  const def = dice.vfxId && library[dice.vfxId] ? cleanVfx(library[dice.vfxId]) : undefined;
  if (dice.vfxId) {
    return (
      <div className="die-effects die-vfx" aria-label="This die's VFX">
        <span className="chip static vfx-chip" title={def ? "Plays as this die lands" : "Deleted from the VFX library"}>
          <Sparkles aria-hidden="true" />
          {def?.name || (def ? "Unnamed" : "(deleted)")}
          <span className="muted">&nbsp;· {def?.perHit ? "Attack set" : "on landing"}</span>
          <button type="button" className="link" aria-label={`Remove ${def?.name ?? "VFX"} from this die`} onClick={() => set("")}>
            <X aria-hidden="true" />
          </button>
        </span>
      </div>
    );
  }
  const all = Object.entries(library)
    .map(([id, d]) => [id, cleanVfx(d)] as const)
    .filter(([, d]) => d.layers.length && !d.cinematic)
    .sort((a, b) => Number(!!b[1].perHit) - Number(!!a[1].perHit) || a[1].name.localeCompare(b[1].name));
  if (!all.length) return null;
  return (
    <div className="die-effects die-vfx">
      <div className="library-pick row wrap">
        <select aria-label="Play a VFX as this die lands" className="piece add" value="" onChange={(e) => e.target.value && set(e.target.value)}>
          <option value="">+ VFX on this die…</option>
          {all.map(([id, d]) => (
            <option key={id} value={id}>
              {d.name || "Unnamed"}
              {d.perHit ? " (Attack set)" : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
