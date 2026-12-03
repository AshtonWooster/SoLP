import { ChevronRight, Hammer, LibraryBig, LifeBuoy, Plus, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { type GameDoc, type GameRole, type UserDoc } from "../../shared/types.ts";
import type { NextSession } from "../../shared/sessions.ts";
import { useAuth, useDoc } from "../api.ts";
import { visibleGames } from "../../shared/usability.ts";
import { db, friendlyError } from "../firebase.ts";
import { TopBar } from "../components/TopBar.tsx";
import { Footer } from "../components/Footer.tsx";
import { NextSessionLine, useNow } from "../components/sessions/Sessions.tsx";
import { PageLoader, Skeleton } from "../components/feedback/Loader.tsx";
import { NewGamePopup } from "../components/NewGamePopup.tsx";

export function Home() {
  const { user } = useAuth();
  if (user === undefined) return <PageLoader />;
  if (!user) {
    return (
      <>
      <main className="center">
        <h1 className="brand-hero">SoLP</h1>
        <p className="muted">A digital table for the LoR PMTTRPG. Run the board on a big screen, the game from your laptop, and play from your phone.</p>
        <Link className="big-button" to="/signup">Create an account</Link>
        <Link className="big-button secondary" to="/login">Log in</Link>
        <Link to="/help/what-is-a-ttrpg" className="home-learn">New to tabletop RPGs? See how to play</Link>
      </main>
      <Footer />
      </>
    );
  }
  return <Dashboard uid={user.id} name={user.displayName} />;
}

interface GameSummary {
  id: string;
  name: string;
  image?: string;
  role: GameRole;
  gmName: string;
  playerCount: number;
  createdAt: number;
  nextSession?: NextSession;
}

/** The top bar's places, shown again as the front page's three doors, under your games. */
const DOORS: { to: string; title: string; text: string; Icon: LucideIcon }[] = [
  { to: "/library", title: "Library", text: "Each campaign's lore, handouts, notes, maps and characters.", Icon: LibraryBig },
  { to: "/workshop", title: "Workshop", text: "Characters, items, effects and maps other GMs have shared.", Icon: Hammer },
  { to: "/help", title: "Help", text: "Tutorials for players and GMs, how to play, and the rules.", Icon: LifeBuoy },
];

/** The logged-in front page: every game you run or play in, then the Library, Workshop and Help. */
function Dashboard({ uid, name }: { uid: string; name: string }) {
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const now = useNow();
  // Games this person hid from their front page (usability 8B): still theirs, behind "Show hidden games".
  const profile = useDoc<UserDoc>(`users/${uid}`);
  const [showHidden, setShowHidden] = useState(false);
  const split = visibleGames(games ?? [], profile.data?.hiddenGames);

  // Live list: a game you join or create on another device shows up here right away.
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, "games"), where("memberIds", "array-contains", uid)),
        (snap) =>
          setGames(
            snap.docs
              .map((d) => {
                const g = d.data() as GameDoc;
                return {
                  id: d.id,
                  name: g.name,
                  image: g.image,
                  role: g.members[uid]?.role ?? "player",
                  gmName: g.members[g.gmId]?.displayName ?? "",
                  playerCount: Object.values(g.members).filter((m) => m.role === "player").length,
                  createdAt: g.createdAt,
                  nextSession: g.nextSession,
                };
              })
              .sort((a, b) => b.createdAt - a.createdAt),
          ),
        (err) => setError(friendlyError(err)),
      ),
    [uid],
  );

  return (
    <>
      <TopBar />
      <main className="home">
        <header className="home-hero">
          <p className="home-kicker">
            <span className="ornament" aria-hidden="true" />
            Seed of Light
            <span className="ornament" aria-hidden="true" />
          </p>
          <h1>Welcome back{name ? `, ${name}` : ""}</h1>
        </header>

        <section className="home-games" aria-labelledby="your-games">
          <h2 id="your-games" className="home-section-title">
            <span>Your games</span>
          </h2>
          {error && <p className="error">{error}</p>}
          {games === null && !error ? (
            <Skeleton rows={2} kind="card" />
          ) : (
            <ul className="game-grid">
              {(showHidden ? [...split.shown, ...split.hidden] : split.shown).map((g) => (
                <li key={g.id}>
                  <Link to={`/games/${g.id}`} className={"game-card game-tile" + (g.image ? " has-image" : "")}>
                    {g.image ? <img className="game-card-image" src={g.image} alt="" /> : <span className="game-tile-mark" aria-hidden="true">{g.name.trim().charAt(0)}</span>}
                    <span className={`role-badge role-${g.role}`}>{g.role === "gm" ? "GM" : "Player"}</span>
                    <span className="game-tile-foot">
                      <span className="game-name">{g.name}</span>
                      <span className="muted">
                        GM: {g.gmName} · {g.playerCount} player{g.playerCount === 1 ? "" : "s"}
                      </span>
                      <NextSessionLine next={g.nextSession} now={now} />
                    </span>
                  </Link>
                </li>
              ))}
              <li>
                <button type="button" className="game-card game-tile new-game-tile" onClick={() => setAdding(true)}>
                  <span className="new-game-seal" aria-hidden="true">
                    <Plus />
                  </span>
                  <span className="game-name">New Game</span>
                  <span className="muted small">Create a game or join one</span>
                </button>
              </li>
            </ul>
          )}
          {split.hidden.length > 0 && (
            <button type="button" className="link small" onClick={() => setShowHidden((v) => !v)}>
              {showHidden ? "Hide hidden games" : `Show hidden games (${split.hidden.length})`}
            </button>
          )}
          {games?.length === 0 && <p className="muted home-empty">You're not in any games yet. Press New Game to create one, or join with the invite code your GM sent you.</p>}
        </section>

        <nav className="home-doors" aria-label="Explore">
          {DOORS.map(({ to, title, text, Icon }) => (
            <Link key={to} to={to} className="home-door gilt-corners">
              <span className="home-door-seal" aria-hidden="true">
                <Icon />
              </span>
              <span className="home-door-body">
                <span className="home-door-title">{title}</span>
                <span className="muted small">{text}</span>
              </span>
              <ChevronRight className="home-door-go" aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </main>
      {adding && <NewGamePopup onClose={() => setAdding(false)} />}
      <Footer build />
    </>
  );
}
