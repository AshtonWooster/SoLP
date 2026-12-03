import { ResourceIcon, type ResourceKey } from "../LorIcons.tsx";
import { barFill, lightPips } from "./hud.ts";

export interface HudResource {
  key: ResourceKey;
  label: string;
  v?: number;
  max?: number;
}

/** One resource on the phone: its emblem, name, value and a bar (Light as pips when it fits). */
export function ResourceTile({ res }: { res: HudResource }) {
  const { pct, negative } = barFill(res.v, res.max);
  const pips = res.key === "light" ? lightPips(res.v, res.max) : null;
  return (
    <div className={`hud-res hud-${res.key}` + (negative ? " negative" : "")} aria-label={`${res.label} ${res.v ?? "?"} of ${res.max ?? "?"}`}>
      <div className="hud-res-top">
        <ResourceIcon res={res.key} size={13} />
        <span className="hud-res-label">{res.label}</span>
        <span className="hud-res-val">
          {res.v === undefined ? "–" : res.v < 0 ? `−${Math.abs(res.v)}` : res.v}
          <small>/{res.max ?? "–"}</small>
        </span>
      </div>
      {pips ? (
        <div className="hud-pips" aria-hidden="true">
          {pips.map((on, i) => (
            <i key={i} className={on ? "on" : undefined} />
          ))}
        </div>
      ) : (
        <div className="hud-bar" aria-hidden="true">
          <i style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
