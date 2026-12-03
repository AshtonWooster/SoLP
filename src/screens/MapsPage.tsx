import { Link, useParams, useSearchParams } from "react-router-dom";
import type { GameDoc, TableAction } from "../../shared/types.ts";
import { useAuth, useDoc } from "../api.ts";
import { useTakeoverCheck } from "../net/takeover.ts";
import { useHost } from "../net/hooks.ts";
import { TopBar } from "../components/TopBar.tsx";
import { TableError } from "../components/TableError.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { ConnectionBadge } from "../components/Status.tsx";
import { MapWorkspace } from "../components/maps/EditMode.tsx";
import { useState } from "react";

/**
 * The map editor as its own page, opened from the game page: the top bar stays, and the GM screen's
 * table tools don't. It opens the game's table the way the GM screen does, so edits save the same
 * way and players already at the table see changes to their map.
 */
export function MapsPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = !!user && game.data?.gmId === user.id;
  const takeover = useTakeoverCheck(id, isGm);
  const { snapshot, host } = useHost(id, user, takeover.status === "go" ? game.data : undefined);
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState("");

  const page = (body: React.ReactNode) => (
    <div className="maps-page">
      <TopBar />
      {body}
    </div>
  );

  if (game.error) return <TableError error={game.error} gameId={id} />;
  if (game.loading) return <PageLoader />;
  if (!isGm) return <TableError error="Only the GM can edit this game's maps." gameId={id} />;
  if (takeover.status === "checking") return <PageLoader />;
  if (takeover.status === "ask") {
    return page(
      <main className="center waiting-screen">
        <div className="waiting-card panel" role="alertdialog" aria-labelledby="takeover-title">
          <h2 id="takeover-title">Your table may be open on another screen</h2>
          <p className="muted">
            The GM screen for this game may be running somewhere else. Editing maps here moves the table to this page, and that screen stops. Use Edit Mode on the GM screen to
            edit maps while the game runs.
          </p>
          <div className="row waiting-actions">
            <button type="button" className="big-button" autoFocus onClick={takeover.takeOver}>
              Edit maps here
            </button>
            <Link to={`/games/${id}`}>← Back to the game</Link>
          </div>
        </div>
      </main>,
    );
  }
  if (snapshot.status === "replaced") return <TableError error="This game's table is now open on another screen. Close this page, or reload to edit maps here." gameId={id} />;
  if (snapshot.status === "error") return <TableError error={snapshot.error ?? "Couldn't open the table."} gameId={id} />;

  const act = (action: TableAction): boolean => {
    try {
      host?.act(action);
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
        <Link to={`/games/${id}/gm?mode=edit${params.get("map") ? `&map=${encodeURIComponent(params.get("map")!)}` : ""}`}>Run the game from here</Link>
        {error && <span className="error">{error}</span>}
        <ConnectionBadge status={snapshot.status} />
      </header>
      {!table ? (
        <p className="muted">Opening the maps…</p>
      ) : (
        <MapWorkspace gameId={id} table={table} act={act} mapId={params.get("map")} onMapId={(mapId) => setParams({ map: mapId }, { replace: true })} />
      )}
    </main>,
  );
}
