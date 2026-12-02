import { Navigate, useSearchParams } from "react-router-dom";
import { pickLibrary } from "../../shared/libraryHub.ts";
import { useAuth } from "../api.ts";
import { lastLibrary, LibraryGameList, useLibraryGames } from "../components/library/LibrarySwitcher.tsx";
import { TopBar } from "../components/TopBar.tsx";

/**
 * The top bar's Library (shared/libraryHub.ts). It goes straight to the library you used last on
 * this device, reading nothing; otherwise it reads your games once and lets you pick one.
 */
export function LibraryHub() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const choosing = params.has("pick");
  const last = choosing ? null : lastLibrary();
  const { games, error } = useLibraryGames(user?.id, !last);
  const go = pickLibrary(games, last);
  if (go) return <Navigate to={`/library/${go}`} replace />;
  return (
    <>
      <TopBar />
      <main className="lib-hub">
        <header className="sheet-header">
          <h1>Library</h1>
          <p className="muted">Each of your games keeps its own Campaign library. Pick one to open; you can switch at any time from the top of the library.</p>
        </header>
        <section className="panel">{error ? <p className="error">{error}</p> : games ? <LibraryGameList games={games} /> : <p className="muted">Loading your games…</p>}</section>
      </main>
    </>
  );
}
