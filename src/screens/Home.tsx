import { ChevronLeft, ChevronRight, Crown, DoorOpen, Hammer, LibraryBig, LifeBuoy, Plus, type LucideIcon } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { playersCanSeeSchedule, type GameDoc, type GameRole, type UserDoc } from "../../shared/types.ts";
import type { NextSession } from "../../shared/sessions.ts";
import { useAuth, useDoc } from "../api.ts";
import { visibleGames } from "../../shared/usability.ts";
import { createGameFn, db, friendlyError } from "../firebase.ts";
import { TopBar } from "../components/TopBar.tsx";
import { Footer } from "../components/Footer.tsx";
import { StableLabel } from "../components/StableLabel.tsx";
import { NextSessionLine, useGmSchedule, useNow } from "../components/sessions/Sessions.tsx";
import { PageLoader, Skeleton } from "../components/feedback/Loader.tsx";
import { Overlay } from "../components/player/Overlay.tsx";
import { isGameGm } from "../../shared/gms.ts";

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
  /** The GM's own game with the schedule hidden from players: its next session is in gm/schedule. */
  gmSchedule: boolean;
}

/** A hidden schedule's next session, for the GM's own box only. */
function GmNextSession({ gameId, now }: { gameId: string; now: number }) {
  const s = useGmSchedule(gameId, true);
  return <NextSessionLine next={s.data ?? undefined} now={now} />;
}

/** The top bar's places, shown again as the front page's three doors. */
const DOORS: { to: string; title: string; text: string; Icon: LucideIcon }[] = [
  { to: "/library", title: "Library", text: "Each campaign's lore, handouts, notes, maps and characters.", Icon: LibraryBig },
  { to: "/workshop", title: "Workshop", text: "Characters, items, effects and maps other GMs have shared.", Icon: Hammer },
  { to: "/help", title: "Help", text: "Tutorials for players and GMs, how to play, and the rules.", Icon: LifeBuoy },
];

/** The logged-in front page: the Library, Workshop and Help, then every game you run or play in. */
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
                  gmSchedule: isGameGm(g, uid) && !playersCanSeeSchedule(g),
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
                      {g.gmSchedule ? <GmNextSession gameId={g.id} now={now} /> : <NextSessionLine next={g.nextSession} now={now} />}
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
      </main>
      {adding && <NewGamePopup onClose={() => setAdding(false)} />}
      <Footer build />
    </>
  );
}

/** The New Game tile's popup: pick Create or Join, then fill in the one field it needs. */
export function NewGamePopup({ onClose, start }: { onClose: () => void; start?: "create" | "join" }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"create" | "join" | undefined>(start);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await createGameFn({ name });
      navigate(`/games/${data.id}`);
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/join/${encodeURIComponent(code.trim().toUpperCase())}`);
  };

  const back = (
    <button type="button" className="link new-game-back" onClick={() => (setMode(undefined), setError(""))}>
      <ChevronLeft aria-hidden="true" /> Back
    </button>
  );

  return (
    <Overlay title={mode === "create" ? "Create a game" : mode === "join" ? "Join a game" : "New Game"} onClose={onClose}>
      <div className="new-game">
        {!mode && (
          <div className="new-game-choices">
            <button type="button" className="new-game-choice gilt-corners" onClick={() => setMode("create")}>
              <Crown className="new-game-icon" aria-hidden="true" />
              <strong>Create a game</strong>
              <span className="muted small">Start a new campaign. You'll be its GM.</span>
            </button>
            <button type="button" className="new-game-choice gilt-corners" onClick={() => setMode("join")}>
              <DoorOpen className="new-game-icon" aria-hidden="true" />
              <strong>Join a game</strong>
              <span className="muted small">Enter the invite code your GM sent you.</span>
            </button>
          </div>
        )}
        {mode === "create" && (
          <form className="stack" onSubmit={create}>
            <p className="muted">You'll be the GM. You can rename it and set its image later in Game settings.</p>
            <input placeholder="Game name" aria-label="Game name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus />
            {error && <p className="error">{error}</p>}
            <div className="row-between">
              {back}
              <button disabled={busy}>
                <StableLabel labels={["Create game", "Creating…"]} show={busy ? 1 : 0} />
              </button>
            </div>
          </form>
        )}
        {mode === "join" && (
          <form className="stack" onSubmit={join}>
            <p className="muted">Your GM finds the code in Game settings. An invite link works too: just open it.</p>
            <input className="invite-code-input" placeholder="Invite code" aria-label="Invite code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} required autoFocus autoCapitalize="characters" autoComplete="off" />
            <div className="row-between">
              {back}
              <button>Join</button>
            </div>
          </form>
        )}
      </div>
    </Overlay>
  );
}
