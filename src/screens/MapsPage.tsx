import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { GameDoc, TableAction } from "../../shared/types.ts";
import { useAuth, useDoc } from "../api.ts";
import { useMapEditorTable } from "../net/useMapEditor.ts";
import { TopBar } from "../components/TopBar.tsx";
import { TableError } from "../components/TableError.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { MapWorkspace } from "../components/maps/EditMode.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { useState } from "react";

/**
 * The Map editor as its own menu, opened from the game page: the top bar stays, and nothing of the
 * live game opens. It doesn't host the table (no WebRTC, no session for phones and the board), reads
 * the saved table once and saves only the parts that change (src/net/mapEditor.ts). If a GM screen
 * is running the game, the GM edits maps there in Edit Mode, or closes it to edit here.
 */
export function MapsPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = !!user && isGameGm(game.data, user.id);
  const { snapshot, editor } = useMapEditorTable(id, user, isGm);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const mapParam = params.get("map");
  const gmEditLink = `/games/${id}/gm?mode=edit${mapParam ? `&map=${encodeURIComponent(mapParam)}` : ""}`;

  const page = (body: React.ReactNode) => (
    <div className="maps-page">
      <TopBar />
      {body}
    </div>
  );

  if (game.error) return <TableError error={game.error} gameId={id} />;
  if (game.loading) return <PageLoader />;
  if (!isGm) return <TableError error="Only the game's GMs can edit its maps." gameId={id} />;
  if (snapshot.status === "error") return <TableError error={snapshot.error ?? "Couldn't open the maps."} gameId={id} />;
  if (snapshot.status === "checking" || snapshot.status === "loading") return page(<PageLoader />);
  if (snapshot.status === "ask") {
    const since = snapshot.since ? new Date(snapshot.since).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "earlier";
    return page(
      <main className="center waiting-screen">
        <div className="waiting-card panel" role="alertdialog" aria-labelledby="maps-live-title">
          <h2 id="maps-live-title">This game may be running on the GM screen</h2>
          <p className="muted">
            A GM screen for this game opened {since}. While it runs, edit maps there in Edit Mode, so players see your changes. If that screen is closed, or you're done
            with it, close the table and edit maps here: phones and the board wait until a GM screen opens again.
          </p>
          <div className="row waiting-actions">
            <button type="button" className="big-button" autoFocus onClick={() => navigate(gmEditLink)}>
              Edit maps on the GM screen
            </button>
            <button type="button" onClick={() => void editor?.closeLiveAndEdit()}>
              Close the table and edit here
            </button>
            <Link to={`/games/${id}`}>← Back to the game</Link>
          </div>
        </div>
      </main>,
    );
  }
  if (snapshot.status === "live") {
    return page(
      <main className="center waiting-screen">
        <div className="waiting-card panel" role="alertdialog" aria-labelledby="maps-live-title">
          <h2 id="maps-live-title">The game opened on the GM screen</h2>
          <p className="muted">Your map edits are saved. The GM screen is running the game now, so keep editing maps there in Edit Mode, where players see your changes.</p>
          <div className="row waiting-actions">
            <button type="button" className="big-button" autoFocus onClick={() => navigate(gmEditLink)}>
              Edit maps on the GM screen
            </button>
            <Link to={`/games/${id}`}>← Back to the game</Link>
          </div>
        </div>
      </main>,
    );
  }

  const act = (action: TableAction): boolean => {
    try {
      editor?.act(action);
      setError("");
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };
  const table = snapshot.table;

  return page(
    <main className="gm gm-edit maps-page-main">
      <header className="gm-header">
        <Link to={`/games/${id}`} className="muted">
          ← {game.data!.name}
        </Link>
        <h1 className="maps-page-title">Map editor</h1>
        <Link to={gmEditLink}>Run the game</Link>
        {(error || snapshot.error) && <span className="error">{error || snapshot.error}</span>}
        <span className={"badge " + (snapshot.saving ? "bad" : "ok")} aria-live="polite">
          {snapshot.saving ? "Saving…" : "Saved"}
        </span>
      </header>
      {table && <MapWorkspace gameId={id} table={table} act={act} standalone mapId={mapParam} onMapId={(mapId) => setParams({ map: mapId }, { replace: true })} />}
    </main>,
  );
}
