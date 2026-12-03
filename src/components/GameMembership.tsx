import { doc, setDoc } from "firebase/firestore";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toggleHidden } from "../../shared/usability.ts";
import type { UserDoc } from "../../shared/types.ts";
import { useDoc } from "../api.ts";
import { db, friendlyError, removePlayerFn } from "../firebase.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { toast } from "./feedback/toastStore.ts";

/**
 * At the foot of a game's page (usability 8B): hide it from your front page (you stay in it), and
 * for players, leave it for good. A GM hands the game over in Game settings first.
 */
export function GameMembership({ gameId, gameName, uid, isGm }: { gameId: string; gameName: string; uid: string; isGm: boolean }) {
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
  return (
    <div className="game-membership row wrap">
      {!profile.loading && (
        <button type="button" className="link small" onClick={() => void setHidden(!hidden)}>
          {hidden ? "Show on my front page" : "Hide from my games"}
        </button>
      )}
      {!isGm && (
        <ConfirmButton className="danger small" confirmLabel="Leave?" confirmHint="Your character in this game is deleted for good." ms={4000} disabled={busy} onConfirm={() => void leave()}>
          Leave game
        </ConfirmButton>
      )}
    </div>
  );
}
