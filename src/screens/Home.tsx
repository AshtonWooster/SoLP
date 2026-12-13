import { ChevronRight, Hammer, LibraryBig, LifeBuoy, Plus, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { type GameDoc, type GameRole } from "../../shared/types.ts";
import { soonestSession, type NextSession } from "../../shared/sessions.ts";
import { useAuth } from "../api.ts";
import { db, friendlyError } from "../firebase.ts";
import { TopBar } from "../components/TopBar.tsx";
import { Logo } from "../components/Logo.tsx";
import { Footer } from "../components/Footer.tsx";
import { BetaNotice } from "../components/BetaNotice.tsx";
import { NextSessionLine, useNow } from "../components/sessions/Sessions.tsx";
import { PageLoader, Skeleton } from "../components/feedback/Loader.tsx";
import { NewGamePopup } from "../components/NewGamePopup.tsx";
import { TourStop } from "../tours.tsx";

export function Home() {
  const { user } = useAuth();
  if (user === undefined) return <PageLoader />;
  if (!user) {
    return (
      <>
      <main className="center">
        <Logo className="brand-mark-hero" />
        <h1 className="brand-hero">SoLP</h1>
        <p className="muted">A digital table for the LoR PMTTRPG. Run the board on a big screen, the game from your laptop, and play from your phone.</p>
        <Link className="big-button" to="/signup">Create an account</Link>
        <Link className="big-button secondary" to="/login">Log in</Link>
        <Link to="/help/what-is-a-ttrpg" className="home-learn">New to tabletop RPGs? See how to play</Link>
        <Link to="/learn" className="home-learn">Or learn the rules on a practice table</Link>
        <BetaNotice />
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
  // The game the Limbus theme's preview card shows: the one you last hovered or focused, else the first.
  const [focused, setFocused] = useState(0);
  const now = useNow();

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
        <BetaNotice />
        <header className="home-hero">
          <p className="home-kicker">
            <span className="ornament" aria-hidden="true" />
            Seed of Light Project
            <span className="ornament" aria-hidden="true" />
          </p>
          <h1 className="home-greet">Welcome back{name ? `, ${name}` : ""}</h1>
          <HeroRing />
          {games && games.length > 0 && <HomeStats games={games} now={now} />}
        </header>

        <section className="home-games" aria-labelledby="your-games" data-tour="games">
          <h2 id="your-games" className="home-section-title">
            <span>Your games</span>
          </h2>
          {error && <p className="error">{error}</p>}
          {games === null && !error ? (
            <Skeleton rows={2} kind="card" />
          ) : (
            <ul className="game-grid">
              {(games ?? []).map((g, i) => (
                <li key={g.id} onMouseEnter={() => setFocused(i)} onFocus={() => setFocused(i)}>
                  <Link to={`/games/${g.id}`} className={"game-card game-tile" + (g.image ? " has-image" : "")}>
                    {g.image ? <img className="game-card-image" src={g.image} alt="" /> : <span className="game-tile-mark" aria-hidden="true">{g.name.trim().charAt(0)}</span>}
                    <span className="game-tile-flap" aria-hidden="true" />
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
                <button type="button" className="game-card game-tile new-game-tile" data-tour="new-game" onClick={() => setAdding(true)}>
                  <span className="new-game-seal" aria-hidden="true">
                    <Plus />
                  </span>
                  <span className="game-name">New Game</span>
                  <span className="muted small">Create a game or join one</span>
                </button>
              </li>
            </ul>
          )}
          {games && games.length > 0 && <GamePreview game={games[Math.min(focused, games.length - 1)]} now={now} />}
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
      {games !== null && !adding && <TourStop page="home" />}
      {adding && <NewGamePopup onClose={() => setAdding(false)} />}
      <Footer build />
    </>
  );
}

/**
 * Library Hall's slow gilded ring behind the greeting. Only that theme shows it (themes-menus.css);
 * it is drawn once, here, so the page needs no image.
 */
function HeroRing() {
  return (
    <svg className="home-ring" viewBox="0 0 520 520" aria-hidden="true" focusable="false">
      <g className="home-ring-outer" fill="none" stroke="currentColor">
        <circle cx="260" cy="260" r="250" strokeWidth=".8" opacity=".5" />
        <circle cx="260" cy="260" r="236" strokeWidth=".5" strokeDasharray="2 9" />
        <path d="M260 10v18M260 492v18M10 260h18M492 260h18" />
      </g>
      <g className="home-ring-inner" fill="none" stroke="currentColor" opacity=".7">
        <circle cx="260" cy="260" r="200" strokeWidth=".6" />
        <circle cx="260" cy="260" r="190" strokeWidth="6" strokeDasharray="1 14" opacity=".5" />
        <path d="M260 60l8 14h-16z M260 460l8-14h-16z M60 260l14-8v16z M460 260l-14-8v16z" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

/** Reception's console readout under the greeting: games you run, games you play, and the soonest session. */
function HomeStats({ games, now }: { games: GameSummary[]; now: number }) {
  const running = games.filter((g) => g.role === "gm").length;
  const next = soonestSession(games, now);
  return (
    <dl className="home-stats">
      <div>
        <dt>Running</dt>
        <dd>{String(running).padStart(2, "0")}</dd>
      </div>
      <div>
        <dt>Playing</dt>
        <dd>{String(games.length - running).padStart(2, "0")}</dd>
      </div>
      <div>
        <dt>Next session</dt>
        <dd>{next ? new Date(next.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "None planned"}</dd>
      </div>
    </dl>
  );
}

/** Limbus's title card beside the list: the game you're pointing at, larger, with a way in. */
function GamePreview({ game, now }: { game: GameSummary; now: number }) {
  const next = game.nextSession && game.nextSession.at > now ? game.nextSession : undefined;
  return (
    <aside className="home-preview" aria-label={`${game.name} preview`}>
      <div className="home-preview-card">
        {game.image ? <img src={game.image} alt="" /> : <span className="home-preview-figure" aria-hidden="true" />}
        <span className="home-preview-slash" aria-hidden="true" />
        <span className="home-preview-role">{game.role === "gm" ? "You run this table" : `GM ${game.gmName}`}</span>
        <span className="home-preview-name">{game.name}</span>
      </div>
      <dl>
        <dt>Players</dt>
        <dd>{game.playerCount}</dd>
        <dt>Next</dt>
        <dd>{next ? new Date(next.at).toLocaleString(undefined, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Not scheduled yet"}</dd>
      </dl>
      <Link className="home-preview-go" to={`/games/${game.id}`}>
        Enter the game <ChevronRight aria-hidden="true" />
      </Link>
    </aside>
  );
}
