import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, getDocs, query, where } from "firebase/firestore";
import { LAST_LIBRARY_KEY, libraryGames, type LibraryGame } from "../../../shared/libraryHub.ts";
import type { GameDoc } from "../../../shared/types.ts";
import { db, friendlyError } from "../../firebase.ts";

/** The library opened last on this device, for the top bar's Library. */
export function lastLibrary(): string | null {
  try {
    return localStorage.getItem(LAST_LIBRARY_KEY);
  } catch {
    return null;
  }
}

export function rememberLibrary(gameId: string) {
  try {
    localStorage.setItem(LAST_LIBRARY_KEY, gameId);
  } catch {
    // Private windows and blocked storage: the top bar just asks which library next time.
  }
}

export function forgetLibrary() {
  try {
    localStorage.removeItem(LAST_LIBRARY_KEY);
  } catch {
    // Nothing to forget.
  }
}

/** The games you're in, read once (not live), so the switcher costs one read per game only when it's opened. */
export function useLibraryGames(uid: string | undefined, load: boolean): { games?: LibraryGame[]; error: string } {
  const [state, setState] = useState<{ games?: LibraryGame[]; error: string }>({ error: "" });
  const loaded = useRef(false);
  useEffect(() => {
    if (!uid || !load || loaded.current) return;
    loaded.current = true;
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", uid)))
      .then((snap) => setState({ games: libraryGames(snap.docs.map((d) => ({ id: d.id, data: d.data() as GameDoc })), uid), error: "" }))
      .catch((err) => (setState({ error: friendlyError(err) }), (loaded.current = false)));
  }, [uid, load]);
  return state;
}

/** The game list: each game's library, marked with your role there. */
export function LibraryGameList({ games, current }: { games: LibraryGame[]; current?: string }) {
  if (!games.length) return <p className="muted small">You're not in any games yet. Create or join one from your games to get a library.</p>;
  return (
    <ul className="plain lib-switch-list" role="list">
      {games.map((g) => (
        <li key={g.id}>
          <Link to={`/library/${g.id}`} className={g.id === current ? "lib-switch-item active" : "lib-switch-item"} aria-current={g.id === current ? "page" : undefined}>
            <span className="lib-switch-name">{g.name}</span>
            <span className="muted small">{g.role === "gm" ? "You're the GM" : "Player"}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "Switch library": a menu of your games' libraries, read when it first opens. */
export function LibrarySwitcher({ uid, gameId, gameName }: { uid: string; gameId: string; gameName: string }) {
  const [open, setOpen] = useState(false);
  const { games, error } = useLibraryGames(uid, open);
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => (document.removeEventListener("mousedown", close), document.removeEventListener("keydown", close));
  }, [open]);
  useEffect(() => setOpen(false), [gameId]);
  return (
    <div className="lib-switch" ref={box}>
      <button type="button" className="lib-switch-button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        <span className="muted small">Library of</span>
        <strong>{gameName}</strong>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className="lib-switch-menu panel" role="menu" aria-label="Switch library">
          {error ? <p className="error small">{error}</p> : games ? <LibraryGameList games={games} current={gameId} /> : <p className="muted small">Loading your games…</p>}
          <button type="button" className="link small" onClick={() => navigate(`/games/${gameId}`)}>
            Go to {gameName}
          </button>
        </div>
      )}
    </div>
  );
}
