// A player publishes the character they made in this game to the Workshop (any game allows it now;
// it used to be a Game setting). What the sheet uses from the item and effect libraries goes along,
// so it works in another game.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import type { Character } from "../../shared/character.ts";
import { buildPackage, type SolpPackage } from "../../shared/packages.ts";
import type { GameDoc } from "../../shared/types.ts";
import { useAuth, useDoc } from "../api.ts";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, PageHeader, gameCrumbs } from "../components/shell/GameShell.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { PublishForm } from "../components/workshop/PublishForm.tsx";
import { db, friendlyError } from "../firebase.ts";
import { PageLoader } from "../components/feedback/Loader.tsx";

export function PublishCharacter() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const game = useDoc<GameDoc>(`games/${id}`);
  const [pkg, setPkg] = useState<SolpPackage | null>(null);
  const [error, setError] = useState("");
  const allowed = !!user && !!game.data;
  useEffect(() => {
    if (!user || !allowed) return;
    (async () => {
      const sheet = (await getDoc(doc(db, "games", id, "characters", user.id))).data() as Character | undefined;
      if (!sheet) throw new Error("You don't have a character in this game yet.");
      const col = async (name: string) => Object.fromEntries((await getDocs(collection(db, "games", id, name))).docs.map((d) => [d.id, d.data()]));
      const [items, effects] = await Promise.all([col("items"), col("effects")]);
      // Their own sheet only, without what's waiting for the GM.
      const { pendingEdits: _p, ...clean } = sheet;
      const assets = { characters: { [user.id]: { ...clean, ownerId: user.id } }, items, effects } as never;
      setPkg(buildPackage(assets, [{ kind: "characters", id: user.id }], { name: sheet.name.trim() || "Character", now: Date.now(), game: game.data!.name }).pkg);
    })().catch((err) => setError(err instanceof Error && !(err as { code?: string }).code ? err.message : friendlyError(err)));
  }, [user, allowed, id, game.data]);

  if (game.loading) return <PageLoader />;
  return (
    <>
      <GameShell gameId={id} width="reading">
      <main className="packages-page">
        <PageHeader crumbs={[...gameCrumbs(id, game.data?.name), { label: PLACE_NAMES.character, to: `/games/${id}/characters/${user?.id ?? ""}` }]} title="Publish my character" />
        {!allowed && <p className="error">You can publish only a character from a game you're in.</p>}
        {error && <p className="error">{error}</p>}
        {allowed && pkg && (
          <PublishForm
            pkg={pkg}
            gameId={id}
            onCancel={() => navigate(`/games/${id}/characters/${user!.id}`)}
            onDone={(listingId) => navigate(`/workshop/${listingId}`)}
          />
        )}
      </main>
      </GameShell>
    </>
  );
}
