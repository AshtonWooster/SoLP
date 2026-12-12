import { Link } from "react-router-dom";
import { MonitorOff, MonitorPlay, Play, RefreshCw, Smartphone, UserPen } from "lucide-react";
import type { ClientSnapshot } from "../net/client.ts";
import { Loader } from "./feedback/Loader.tsx";
import { JoinWithCode } from "./JoinWithCode.tsx";
import { ConnectionCheck } from "./ConnectionCheck.tsx";
import { NOT_MEMBER } from "../../shared/usability.ts";
import { useAuth, useDoc } from "../api.ts";
import type { GameDoc } from "../../shared/types.ts";
import { isGameGm } from "../../shared/gms.ts";

/**
 * Shown on a board, GM remote or phone until it has the table from the GM's screen (design/cohesion-audit):
 * it says who it waits for, that it joins by itself, and what you can do meanwhile. The game document comes
 * from the listener the page already has, so it costs no extra read.
 */
export function Waiting({ snapshot, gameId, onRetry, view = "phone" }: { snapshot: ClientSnapshot; gameId: string; onRetry?: () => void; view?: "board" | "remote" | "phone" }) {
  const { status } = snapshot;
  const { user } = useAuth();
  const game = useDoc<GameDoc>(gameId ? `games/${gameId}` : null);
  const isGm = isGameGm(game.data, user?.id);
  const waiting = status === "waiting" || status === "connecting";
  const where = view === "board" ? "The board" : view === "remote" ? "The GM remote" : "Your table view";
  const title = waiting ? (isGm ? "Waiting for the GM screen" : "Waiting for your GM") : status === "closed" ? "Not connected" : "Reconnecting";
  const text =
    snapshot.message ??
    (waiting
      ? isGm
        ? `${where} shows the table once a GM screen is open for ${game.data?.name ?? "this game"}. It joins by itself, no need to reload.`
        : `${where} opens when your GM starts the game. It joins by itself, no need to reload.`
      : status === "closed"
        ? "This device was disconnected from the table."
        : "Can't reach the GM's screen. Retrying…");
  const Icon = status === "closed" ? MonitorOff : view === "board" ? MonitorPlay : Smartphone;
  return (
    <main className="center waiting-screen">
      <div className={"waiting-card panel" + (status === "closed" ? " closed" : "")} role="status" aria-live="polite">
        <div className="waiting-top">
          <span className="waiting-badge">
            <Icon className="waiting-icon" aria-hidden="true" />
          </span>
          <div>
            <h2>{title}</h2>
            <p className={status === "closed" ? "error" : "muted"}>{text}</p>
          </div>
        </div>
        {snapshot.message === NOT_MEMBER ? (
          <>
            <p className="muted small">Got an invite code from the GM? Enter it to join.</p>
            <JoinWithCode />
          </>
        ) : (
          <div className="row waiting-actions">
            <Link to={`/games/${gameId}`} className="button-like quiet waiting-back">
              Back to the game
            </Link>
            {status === "unreachable" && onRetry && (
              <button type="button" onClick={onRetry}>
                <RefreshCw aria-hidden="true" /> Try now
              </button>
            )}
            {status === "closed" && (
              <button type="button" onClick={() => location.reload()}>
                <RefreshCw aria-hidden="true" /> Try again
              </button>
            )}
            {waiting && isGm && (
              <Link to={`/games/${gameId}/gm`} className="button-like go">
                <Play aria-hidden="true" /> Open the GM screen
              </Link>
            )}
            {waiting && !isGm && user && game.data?.members[user.id] && (
              <Link to={`/games/${gameId}/characters/${user.id}`} className="button-like go">
                <UserPen aria-hidden="true" /> My character
              </Link>
            )}
          </div>
        )}
        {waiting && (
          <p className="waiting-foot muted small">
            <Loader size="sm" /> {status === "connecting" ? "Looking for the table…" : "Listening for the GM screen…"}
          </p>
        )}
        {(status === "unreachable" || status === "closed") && snapshot.message !== NOT_MEMBER && <ConnectionCheck compact />}
      </div>
    </main>
  );
}
