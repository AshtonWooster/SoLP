import { FileUp } from "lucide-react";
import { useState } from "react";
import { newId } from "../../../shared/engine.ts";
import type { TableAction } from "../../../shared/types.ts";
import { parseUvtt, UVTT_MAX_BYTES, UvttError, uvttImageBytes, uvttMapName, uvttWalls } from "../../../shared/uvtt.ts";
import { MAX_WALLS } from "../../../shared/walls.ts";
import { friendlyError } from "../../firebase.ts";
import { uploadImage } from "../ImageUpload.tsx";

/**
 * Import a Universal VTT map (.dd2vtt from Dungeondraft, .uvtt from other map makers): its picture
 * becomes a new map's background, uploaded like any background, and its grid sets the map's size.
 */
export function UvttImport({ gameId, act, onCreated }: { gameId: string; act: (a: TableAction) => boolean; onCreated?: (mapId: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = async (file: File) => {
    setError("");
    setDone("");
    if (file.size > UVTT_MAX_BYTES) return setError(`Map files must be under ${UVTT_MAX_BYTES / 1024 / 1024} MB.`);
    setBusy(true);
    try {
      const parsed = parseUvtt(await file.text());
      const ext = parsed.imageType.split("/")[1];
      const picture = new File([uvttImageBytes(parsed) as BlobPart], `${uvttMapName(file.name)}.${ext}`, { type: parsed.imageType });
      const url = await uploadImage(`games/${gameId}/assets/maps`, picture, "mapBackground");
      const id = newId();
      if (act({ type: "createMap", id, name: uvttMapName(file.name), width: parsed.width, height: parsed.height, background: url })) {
        // Its walls and doors too (shared/walls.ts), for Line of sight and Walls block movement.
        const { walls, dropped } = uvttWalls(parsed, MAX_WALLS);
        const withWalls = walls.length > 0 && act({ type: "addWalls", mapId: id, walls });
        setDone(
          `Imported ${uvttMapName(file.name)} (${parsed.width}×${parsed.height})` +
            (withWalls ? ` with ${walls.length} walls and doors${dropped ? ` (${dropped} more left out: a map keeps ${MAX_WALLS})` : ""}.` : "."),
        );
        onCreated?.(id);
      }
    } catch (err) {
      setError(err instanceof UvttError ? err.message : friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="uvtt-import">
      <label className={"button-like" + (busy ? " disabled" : "")} title="Import a map from Dungeondraft or another map maker (.dd2vtt or .uvtt): its picture and grid come in at once">
        <FileUp aria-hidden="true" /> {busy ? "Importing…" : "Import .dd2vtt / .uvtt"}
        <input
          type="file"
          accept=".dd2vtt,.uvtt,.df2vtt,application/json"
          className="sr-only"
          aria-label="Import a Universal VTT map file"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void load(file);
          }}
        />
      </label>
      {error && <p className="error small">{error}</p>}
      {done && <p className="muted small" role="status">{done}</p>}
    </div>
  );
}
