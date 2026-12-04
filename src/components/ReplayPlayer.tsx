// Plays the last combat back on the board (shared/replay.ts): its map and fighters, each Clash and
// One-Sided Attack in turn with the usual animations. Skip ends it.
import { useEffect, useState } from "react";
import { replayTable, type CombatReplay } from "../../shared/replay.ts";
import { useClashPlayback } from "./ClashFx.tsx";
import { Grid } from "./Grid.tsx";
import { MapView } from "./maps/MapView.tsx";

/** Pause between resolutions, in ms. */
const GAP_MS = 700;

export function ReplayPlayer({ replay, onDone }: { replay: CombatReplay; onDone: () => void }) {
  const [upTo, setUpTo] = useState(0);
  const { step, table } = useClashPlayback(replayTable(replay, upTo));
  const total = replay.clashes.length;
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
    <section className="replay-player" aria-label="Combat replay">
      <header className="replay-head">
        <strong>Replay</strong>
        <span className="muted">
          {replay.map.name} · {Math.min(Math.max(upTo, 1), total)} of {total} · {replay.rounds} round{replay.rounds === 1 ? "" : "s"}
        </span>
        <span className="replay-progress" aria-hidden="true">
          <span style={{ width: `${(Math.min(upTo, total) / total) * 100}%` }} />
        </span>
        <button type="button" onClick={onDone}>
          Skip
        </button>
      </header>
      <MapView key="replay">
        <Grid state={table} fx={step} fog="players" />
      </MapView>
    </section>
  );
}
