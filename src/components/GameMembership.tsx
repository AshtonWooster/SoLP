import { doc, setDoc } from "firebase/firestore";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toggleHidden } from "../../shared/usability.ts";
import type { UserDoc } from "../../shared/types.ts";
import { useDoc } from "../api.ts";
import { db, friendlyError, removePlayerFn, setRoleFn } from "../firebase.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { toast } from "./feedback/toastStore.ts";

/**
 * At the foot of a game's page (usability 8B): hide it from your front page (you stay in it), and
 * for players and co-GMs, leave it for good. A co-GM can also step down to player. The owner hands
 * the game over in Game settings first.
 */
export function GameMembership({ gameId, gameName, uid, isOwner, isCoGm }: { gameId: string; gameName: string; uid: string; isOwner: boolean; isCoGm: boolean }) {
  const navigate = useNavigate();
  const profile = useDoc<UserDoc>(`users/${uid}`);
  const [busy, setBusy] = useState(false);
  const hidden = profile.data?.hiddenGames?.includes(gameId) ?? false;
  const setHidden = async (hide: boolean) => {
    try {
      await setDoc(doc(db, "users", uid), { hiddenGames: toggleHidden(profile.data?.hiddenGames, gameId, hide) }, { merge: true });
      toast(hide ? `${gameName} is hidden from your games. It's still here; find it under Show hidden games.` : `${gameName} is back on your front page.`, "ok");
    } catch (err) {
      toast(friendlyError(err), "bad");
    }
  };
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
      {!profile.loading && (
        <button type="button" className="link small" onClick={() => void setHidden(!hidden)}>
          {hidden ? "Show on my front page" : "Hide from my games"}
        </button>
      )}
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
