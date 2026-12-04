import { HardDriveDownload } from "lucide-react";
import { Link } from "react-router-dom";
import { needsExport, reminderText } from "../../shared/exportReminder.ts";
import { useExportMark } from "../exportReminder.ts";

/** GM only: a nudge to save the whole campaign as a .solp file when it's been a while. */
export function ExportReminder({ gameId, createdAt }: { gameId: string; createdAt: number }) {
  const [mark, notNow] = useExportMark(gameId);
  const now = Date.now();
  if (!needsExport(mark, createdAt, now)) return null;
  return (
    <div className="panel export-reminder" role="status">
      <HardDriveDownload aria-hidden="true" />
      <div className="grow">
        <strong>Keep a copy of your campaign</strong>
        <p className="muted small">{reminderText(mark, now)} A .solp file holds your maps, characters, library and art, and you can import it into any game.</p>
      </div>
      <div className="row">
        <Link className="button-like go" to={`/games/${gameId}/packages?all=1`}>Export everything</Link>
        <button type="button" className="link" onClick={notNow}>Not now</button>
      </div>
    </div>
  );
}
