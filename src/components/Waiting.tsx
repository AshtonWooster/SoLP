import { Link } from "react-router-dom";
import { ArrowLeft, MonitorOff, RefreshCw } from "lucide-react";
import type { ClientSnapshot } from "../net/client.ts";
import { Loader } from "./feedback/Loader.tsx";
import { JoinWithCode } from "./JoinWithCode.tsx";
import { ConnectionCheck } from "./ConnectionCheck.tsx";
import { NOT_MEMBER } from "../../shared/usability.ts";

/** Shown on a board or phone until it has the table from the GM's screen. */
export function Waiting({ snapshot, gameId, onRetry }: { snapshot: ClientSnapshot; gameId: string; onRetry?: () => void }) {
  const { status } = snapshot;
  const title = status === "waiting" ? "Waiting for the GM" : status === "closed" ? "Not connected" : status === "connecting" ? "Connecting" : "Reconnecting";
  const text =
    snapshot.message ??
    (status === "waiting"
      ? "The table opens here as soon as the GM opens their screen."
      : status === "connecting"
        ? "Reaching the GM's screen…"
        : status === "closed"
          ? "This device was disconnected from the table."
          : "Can't reach the GM's screen. Retrying…");
  return (
    <main className="center waiting-screen">
      <div className={"waiting-card panel" + (status === "closed" ? " closed" : "")} role="status" aria-live="polite">
        {status === "closed" ? <MonitorOff className="waiting-icon" aria-hidden="true" /> : <Loader />}
        <h2>{title}</h2>
        <p className={status === "closed" ? "error" : "muted"}>{text}</p>
        {snapshot.message === NOT_MEMBER ? (
          <>
            <p className="muted small">Got an invite code from the GM? Enter it to join.</p>
            <JoinWithCode />
          </>
        ) : (
        <div className="row waiting-actions">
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
          <Link to={`/games/${gameId}`} className="waiting-back">
            <ArrowLeft aria-hidden="true" /> Back to the game
          </Link>
        </div>
        )}
        {(status === "unreachable" || status === "closed") && snapshot.message !== NOT_MEMBER && <ConnectionCheck compact />}
      </div>
    </main>
  );
}
