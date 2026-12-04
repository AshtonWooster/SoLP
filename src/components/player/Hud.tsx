import { t } from "../../i18n/index.ts";
import { ResourceIcon, type ResourceKey } from "../LorIcons.tsx";
import { barFill, lightPips } from "./hud.ts";
import { FloatNumbers, useResourceDeltas } from "../../motion/FloatNumbers.tsx";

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
  // A change floats its amount off the tile, and the value ticks (a short pulse; keyed so it replays).
  const deltas = useResourceDeltas([{ owner: "me", key: res.key, value: res.v }]);
  const last = deltas[deltas.length - 1];
  return (
    <div className={`hud-res hud-${res.key}` + (negative ? " negative" : "")} aria-label={t("hud.label", { label: res.label, v: res.v ?? "?", max: res.max ?? "?" })}>
      <div className="hud-res-top">
        <ResourceIcon res={res.key} size={13} />
        <span className="hud-res-label">{res.label}</span>
        <span key={last?.id ?? 0} className={"hud-res-val" + (last ? " tick" : "")}>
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
          <b className="hud-ghost" style={{ width: `${pct}%` }} />
          <i style={{ width: `${pct}%` }} />
        </div>
      )}
      <FloatNumbers items={deltas} />
    </div>
  );
}
