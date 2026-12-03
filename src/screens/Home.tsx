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
      </main>
      <Footer />
      </>
    );
  }
  return <Dashboard uid={user.id} />;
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

/** The logged-in front page: every game you run or play in. */
function Dashboard({ uid }: { uid: string }) {
  const navigate = useNavigate();
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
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
                  gmSchedule: g.gmId === uid && !playersCanSeeSchedule(g),
                };
              })
              .sort((a, b) => b.createdAt - a.createdAt),
          ),
        (err) => setError(friendlyError(err)),
      ),
    [uid],
  );

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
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

  return (
    <>
      <TopBar />
      <main className="dashboard">
        <section>
          <h2>Your games</h2>
          {error && <p className="error">{error}</p>}
          {games === null && !error && <Skeleton rows={3} kind="card" />}
          {games?.length === 0 && <p className="muted">You're not in any games yet. Create one or join with an invite code.</p>}
          <ul className="game-list">
            {(showHidden ? [...split.shown, ...split.hidden] : split.shown).map((g) => (
              <li key={g.id}>
                <Link to={`/games/${g.id}`} className={g.image ? "game-card has-image" : "game-card"}>
                  {g.image && <img className="game-card-image" src={g.image} alt="" />}
                  <span className="game-name">{g.name}</span>
                  <span className={`role-badge role-${g.role}`}>{g.role === "gm" ? "GM" : "Player"}</span>
                  <span className="muted">
                    GM: {g.gmName} · {g.playerCount} player{g.playerCount === 1 ? "" : "s"}
                  </span>
                  {g.gmSchedule ? <GmNextSession gameId={g.id} now={now} /> : <NextSessionLine next={g.nextSession} now={now} />}
                </Link>
              </li>
            ))}
          </ul>
          {split.hidden.length > 0 && (
            <button type="button" className="link small" onClick={() => setShowHidden((v) => !v)}>
              {showHidden ? "Hide hidden games" : `Show hidden games (${split.hidden.length})`}
            </button>
          )}
        </section>
        <section className="dashboard-actions">
          <form className="panel stack" onSubmit={create}>
            <h3>Create a game</h3>
            <p className="muted">You'll be the GM.</p>
            <input placeholder="Game name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
            <button disabled={busy}><StableLabel labels={["Create game", "Creating…"]} show={busy ? 1 : 0} /></button>
          </form>
          <form className="panel stack" onSubmit={join}>
            <h3>Join a game</h3>
            <input placeholder="Invite code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} required />
            <button>Join</button>
          </form>
        </section>
      </main>
      <Footer build />
    </>
  );
}
