// The GM remote (shared/remote.ts): a small GM control view for the phone. It joins the table that
// the GM's laptop hosts, like a second GM screen, and sends the same actions.
import { Minus, Music, Plus, Send, SkipForward, Square, Swords, Volume2 } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth, useDoc } from "../api.ts";
import { isGameGm } from "../../shared/gms.ts";
import { nudgeAction, quickPopup, REMOTE_STEPS, remoteTokens, type RemoteResource } from "../../shared/remote.ts";
import { activeToken } from "../../shared/engine.ts";
import type { GameDoc, TableAction, TableState, Token } from "../../shared/types.ts";
import { useClient } from "../net/hooks.ts";
import { ConnectionBadge } from "../components/Status.tsx";
import { TableError } from "../components/TableError.tsx";
import { Waiting } from "../components/Waiting.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { PHASE_LABELS } from "../components/ActionPanel.tsx";

type Tab = "table" | "sound" | "popup";
const TABS: { key: Tab; label: string }[] = [
  { key: "table", label: "Table" },
  { key: "sound", label: "Sound" },
  { key: "popup", label: "Popup" },
];

export function Remote() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const { snapshot, client } = useClient(id, isGm ? user?.id : undefined, "gm");
  const [tab, setTab] = useState<Tab>("table");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  if (game.error) return <TableError error={game.error} gameId={id} />;
  if (game.loading) return <PageLoader />;
  if (!isGm) return <TableError error="Only the game's GMs can open the GM remote." gameId={id} />;
  const table = snapshot.table;
  if (!table || (snapshot.status !== "connected" && !table)) {
    return <Waiting snapshot={snapshot} gameId={id} view="remote" onRetry={() => client?.retryNow()} />;
  }

  const act = (action: TableAction, ok?: string) => {
    setError("");
    client
      ?.act(action)
      .then(() => ok && setDone(ok))
      .catch((err: Error) => setError(err.message));
  };

  return (
    <main className="remote">
      <header className="remote-head">
        <Link to={`/games/${id}`} className="muted small">
          ← {game.data!.name}
        </Link>
        <ConnectionBadge status={snapshot.status} />
      </header>
      <nav className="remote-tabs" role="tablist" aria-label="GM remote">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => (setTab(t.key), setDone(""))}>
            {t.label}
          </button>
        ))}
      </nav>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      {done && !error && (
        <p className="ok small" role="status">
          {done}
        </p>
      )}
      {tab === "table" && <TablePanel table={table} act={act} />}
      {tab === "sound" && <SoundPanel table={table} act={act} />}
      {tab === "popup" && <PopupPanel act={act} />}
    </main>
  );
}

type Act = (action: TableAction, ok?: string) => void;

function TablePanel({ table, act }: { table: TableState; act: Act }) {
  const combat = table.combat;
  const active = combat ? activeToken(table) : undefined;
  const [open, setOpen] = useState<string | null>(null);
  const [step, setStep] = useState<number>(1);
  const tokens = remoteTokens(table);
  return (
    <>
      <section className="remote-card">
        {combat ? (
          <>
            <div className="row-between">
              <strong>
                <Swords aria-hidden="true" className="remote-icon" /> Round {combat.round}
              </strong>
              <span className="muted small">{PHASE_LABELS[combat.phase]}</span>
            </div>
            <p className="remote-turn">{active ? `${active.name}'s turn` : "Between turns"}</p>
            <button type="button" className="big-button remote-next" onClick={() => act({ type: "endTurn" })}>
              <SkipForward aria-hidden="true" /> Next turn
            </button>
          </>
        ) : (
          <p className="muted small">Not in combat. Start a fight from the GM screen; the turn controls show here once it starts.</p>
        )}
      </section>
      <section className="remote-card">
        <div className="row-between">
          <h2 className="remote-h">Health and Stagger</h2>
          <span className="remote-steps" role="radiogroup" aria-label="Change by">
            {REMOTE_STEPS.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={step === n} className={"small" + (step === n ? " on" : "")} onClick={() => setStep(n)}>
                {n}
              </button>
            ))}
          </span>
        </div>
        {!tokens.length && <p className="muted small">No characters on this map.</p>}
        <ul className="plain remote-tokens">
          {tokens.map((t) => (
            <TokenRow key={t.id} token={t} active={t.id === active?.id} open={open === t.id} onOpen={() => setOpen(open === t.id ? null : t.id)} step={step} act={act} />
          ))}
        </ul>
      </section>
    </>
  );
}

function TokenRow({ token, active, open, onOpen, step, act }: { token: Token; active: boolean; open: boolean; onOpen: () => void; step: number; act: Act }) {
  const r = token.resources;
  const nudge = (kind: RemoteResource, by: number) => {
    const a = nudgeAction(token, kind, by);
    if (a) act(a);
  };
  const bar = (kind: RemoteResource) => {
    const [now, max, label] = kind === "hp" ? [r.hp, r.maxHp, "Health"] : [r.stagger, r.maxStagger, "Stagger"];
    return (
      <div className={`remote-res remote-${kind}`}>
        <span className="remote-res-label">{label}</span>
        <button type="button" className="icon" aria-label={`${label} −${step} for ${token.name}`} onClick={() => nudge(kind, -step)}>
          <Minus aria-hidden="true" />
        </button>
        <span className="remote-res-value">
          {now}
          <span className="muted">/{max}</span>
        </span>
        <button type="button" className="icon" aria-label={`${label} +${step} for ${token.name}`} onClick={() => nudge(kind, step)}>
          <Plus aria-hidden="true" />
        </button>
      </div>
    );
  };
  const pct = (n: number, d: number) => `${Math.max(0, Math.min(100, d > 0 ? (n / d) * 100 : 0))}%`;
  return (
    <li className={"remote-token" + (active ? " active" : "") + (token.hidden ? " hidden-token" : "")}>
      <button type="button" className="remote-token-head" aria-expanded={open} onClick={onOpen}>
        <span className="swatch" style={{ background: token.color }} />
        <span className="remote-token-name">
          {token.name}
          {token.status?.dead ? <span className="muted small"> · Dead</span> : token.status?.unconscious ? <span className="muted small"> · Unconscious</span> : token.status?.knockedOut ? <span className="muted small"> · Knocked Out</span> : token.status?.staggered ? <span className="muted small"> · Staggered</span> : null}
        </span>
        <span className="remote-mini" aria-hidden="true">
          <span className="remote-mini-bar hp" style={{ width: pct(r.hp, r.maxHp) }} />
          <span className="remote-mini-bar stagger" style={{ width: pct(r.stagger, r.maxStagger) }} />
        </span>
        <span className="small remote-token-nums">
          {r.hp}/{r.maxHp}
        </span>
      </button>
      {open && (
        <div className="remote-token-body">
          {bar("hp")}
          {bar("stagger")}
        </div>
      )}
    </li>
  );
}

function SoundPanel({ table, act }: { table: TableState; act: Act }) {
  const sound = table.sound;
  const playlists = sound?.playlists ?? [];
  const pads = sound?.pads ?? [];
  const playing = (["music", "ambience"] as const).filter((l) => sound?.[l] && !sound[l]!.fadeFrom);
  return (
    <>
      <section className="remote-card">
        <h2 className="remote-h">Playing</h2>
        {!playing.length && <p className="muted small">Nothing is playing.</p>}
        {playing.map((l) => (
          <div key={l} className="row-between remote-playing">
            <span>
              <Music aria-hidden="true" className="remote-icon" /> {sound![l]!.name ?? (l === "music" ? "Music" : "Ambience")}
            </span>
            <button type="button" className="small" onClick={() => act({ type: "soundControl", layer: l, op: "fade" })}>
              <Square aria-hidden="true" /> Fade out
            </button>
          </div>
        ))}
      </section>
      <section className="remote-card">
        <h2 className="remote-h">Playlists</h2>
        {!playlists.length && <p className="muted small">Make playlists in the Sound menu on the GM screen.</p>}
        <ul className="plain remote-list">
          {playlists.map((p) => {
            const layer = p.layer ?? "music";
            return (
              <li key={p.id}>
                <button type="button" className="remote-wide" disabled={!p.tracks.length} onClick={() => act({ type: "playSound", layer, tracks: p.tracks, loop: p.loop, shuffle: p.shuffle, playlistId: p.id, name: p.name }, `Playing ${p.name}.`)}>
                  <Music aria-hidden="true" /> {p.name}
                  <span className="muted small"> · {layer === "music" ? "Music" : "Ambience"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="remote-card">
        <h2 className="remote-h">Soundboard</h2>
        {!pads.length && <p className="muted small">Add sound effects to the soundboard on the GM screen.</p>}
        <div className="remote-pads">
          {pads.map((p) => (
            <button key={p.id} type="button" onClick={() => act({ type: "soundEffect", track: p })}>
              <Volume2 aria-hidden="true" /> {p.name}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function PopupPanel({ act }: { act: Act }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const action = quickPopup(title, text);
  return (
    <section className="remote-card">
      <h2 className="remote-h">Quick popup</h2>
      <p className="muted small">Shows on every player's phone. For rolls, rewards or one player only, use Popups on the GM screen.</p>
      <label className="remote-field">
        Title
        <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="The lights go out" />
      </label>
      <label className="remote-field">
        Text
        <textarea value={text} rows={4} maxLength={500} onChange={(e) => setText(e.target.value)} />
      </label>
      <button
        type="button"
        className="big-button"
        disabled={!action}
        onClick={() => {
          if (!action) return;
          act(action, "Sent to the table.");
          setTitle("");
          setText("");
        }}
      >
        <Send aria-hidden="true" /> Send to players
      </button>
    </section>
  );
}
