import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { friendlyError, removePlayerFn, setRoleFn } from "../firebase.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { toast } from "./feedback/toastStore.ts";

/**
 * At the foot of a game's page (usability 8B): players and co-GMs can leave it for good, and a
 * co-GM can step down to player. The owner hands the game over in Game settings first.
 */
export function GameMembership({ gameId, gameName, uid, isOwner, isCoGm }: { gameId: string; gameName: string; uid: string; isOwner: boolean; isCoGm: boolean }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    try {
      await removePlayerFn({ gameId, uid });
      toast(`You left ${gameName}.`, "ok");
      navigate("/");
    } catch (err) {
      toast(friendlyError(err), "bad");
      setBusy(false);
    }
  };
  const stepDown = async () => {
    setBusy(true);
    try {
      await setRoleFn({ gameId, uid, role: "player" });
      toast(`You're a player in ${gameName} now.`, "ok");
    } catch (err) {
      toast(friendlyError(err), "bad");
    }
    setBusy(false);
  };
  return (
    <div className="game-membership row wrap">
      {isCoGm && (
        <ConfirmButton className="small" confirmLabel="Step down?" confirmHint="You stop being a GM and play in this game instead." ms={4000} disabled={busy} onConfirm={() => void stepDown()}>
          Step down to player
        </ConfirmButton>
      )}
      {!isOwner && (
        <ConfirmButton className="danger small" confirmLabel="Leave?" confirmHint="Your character in this game is deleted for good." ms={4000} disabled={busy} onConfirm={() => void leave()}>
          Leave game
        </ConfirmButton>
      )}
    </div>
  );
}
