import { Check, X } from "lucide-react";
import { Link } from "react-router-dom";
import { setupSteps, type SetupKey } from "../../shared/usability.ts";
import { useState } from "react";
import { CopyButton } from "./CopyButton.tsx";

const key = (gameId: string) => `solp.setup.${gameId}`;

/** What this device remembers about a game's setup card: steps opened, and whether it's hidden. */
function load(gameId: string): { visited: SetupKey[]; hidden: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(key(gameId)) ?? "{}");
    return { visited: Array.isArray(v.visited) ? v.visited : [], hidden: !!v.hidden };
  } catch {
    return { visited: [], hidden: false };
  }
}
function save(gameId: string, v: { visited: SetupKey[]; hidden: boolean }) {
  try {
    localStorage.setItem(key(gameId), JSON.stringify(v));
  } catch {
    // Not remembered in a private window.
  }
}

/** Marks a setup step as opened, from a link elsewhere on the game page. */
export function markSetupVisited(gameId: string, step: SetupKey) {
  const v = load(gameId);
  if (!v.visited.includes(step)) save(gameId, { ...v, visited: [...v.visited, step] });
}

/**
 * The GM's "Get your first session ready" card on the game page (usability 6A): the steps in order,
 * each linking where it's done. It hides itself once every step is ticked, or when the GM hides it.
 */
export function SetupCard({
  gameId,
  players,
  withCharacters,
  sessionPlanned,
  inviteUrl,
}: {
  gameId: string;
  players: number;
  withCharacters: number;
  sessionPlanned: boolean;
  inviteUrl: string;
}) {
  const [state, setState] = useState(() => load(gameId));
  const steps = setupSteps({ players, withCharacters, sessionPlanned }, state.visited);
  if (state.hidden || steps.every((s) => s.done)) return null;
  const visit = (k: SetupKey) => {
    const next = { ...state, visited: state.visited.includes(k) ? state.visited : [...state.visited, k] };
    setState(next);
    save(gameId, next);
  };
  const hide = () => {
    const next = { ...state, hidden: true };
    setState(next);
    save(gameId, next);
  };
  const links: Partial<Record<SetupKey, string>> = {
    map: `/games/${gameId}/gm?tab=maps`,
    enemies: `/games/${gameId}/npcs`,
    run: `/games/${gameId}/gm`,
  };
  const done = steps.filter((s) => s.done).length;
  return (
    <section className="panel setup-card" aria-labelledby="setup-title">
      <header className="row-between">
        <h2 id="setup-title">Get your first session ready</h2>
        <span className="muted small">
          {done} of {steps.length}
        </span>
        <button type="button" className="icon" aria-label="Hide this list" title="Hide this list" onClick={hide}>
          <X aria-hidden="true" />
        </button>
      </header>
      <ol className="setup-steps">
        {steps.map((s, i) => (
          <li key={s.key} className={s.done ? "done" : ""}>
            <span className="setup-num" aria-hidden="true">
              {s.done ? <Check /> : i + 1}
            </span>
            <span className="setup-text">
              {links[s.key] ? (
                <Link to={links[s.key]!} onClick={() => visit(s.key)}>
                  {s.label}
                </Link>
              ) : s.key === "session" && !s.done ? (
                <a href="#sessions" onClick={() => visit(s.key)}>
                  {s.label}
                </a>
              ) : (
                <strong>{s.label}</strong>
              )}
              {s.done && <span className="sr-only"> (done)</span>}
              <small className="muted">{s.hint}</small>
            </span>
            {s.key === "invite" && inviteUrl && <CopyButton text={inviteUrl} label="Copy invite link" />}
          </li>
        ))}
      </ol>
    </section>
  );
}
