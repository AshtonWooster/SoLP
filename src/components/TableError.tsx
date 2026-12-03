import { JoinWithCode } from "./JoinWithCode.tsx";
import { NOT_MEMBER } from "../../shared/usability.ts";
import { Link } from "react-router-dom";

export function TableError({ error, gameId }: { error: string; gameId: string }) {
  return (
    <main className="center">
      <p className="error">{error}</p>
      {error === NOT_MEMBER ? (
        <>
          <p className="muted small">Got an invite code from the GM? Enter it to join.</p>
          <JoinWithCode />
        </>
      ) : (
        <Link to={`/games/${gameId}`}>Back to the game</Link>
      )}
    </main>
  );
}
