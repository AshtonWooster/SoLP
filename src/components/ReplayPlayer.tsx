// Plays the last combat back on the board (shared/replay.ts): its map and fighters, each Clash and
// One-Sided Attack in turn with the usual animations. Skip ends it.
import { useEffect, useState } from "react";
import { replayTable, type CombatReplay } from "../../shared/replay.ts";
import { useClashPlayback } from "./ClashFx.tsx";
import { Grid } from "./Grid.tsx";
import { MapView } from "./maps/MapView.tsx";
import { useT } from "../i18n/index.ts";

/** Pause between resolutions, in ms. */
const GAP_MS = 700;

export function ReplayPlayer({ replay, onDone }: { replay: CombatReplay; onDone: () => void }) {
  const [upTo, setUpTo] = useState(0);
  const { step, table } = useClashPlayback(replayTable(replay, upTo));
  const total = replay.clashes.length;
  const tr = useT();
  useEffect(() => {
    if (step) return;
    const t = setTimeout(() => (upTo >= total ? onDone() : setUpTo(upTo + 1)), upTo === 0 ? 1200 : upTo >= total ? 2500 : GAP_MS);
    return () => clearTimeout(t);
  }, [step, upTo, total, onDone]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);
  return (
    <section className="replay-player" aria-label={tr("replay.label")}>
      <header className="replay-head">
        <strong>{tr("replay.title")}</strong>
        <span className="muted">
          {tr("replay.progress", { map: replay.map.name, at: Math.min(Math.max(upTo, 1), total), total, rounds: tr("replay.rounds", { n: replay.rounds }) })}
        </span>
        <span className="replay-progress" aria-hidden="true">
          <span style={{ width: `${(Math.min(upTo, total) / total) * 100}%` }} />
        </span>
        <button type="button" onClick={onDone}>
          {tr("replay.skip")}
        </button>
      </header>
      <MapView key="replay">
        <Grid state={table} fx={step} fog="players" />
      </MapView>
    </section>
  );
}
