// Workshop forks and collections (shared/workshop.ts): the parts of a listing's page that make your
// own version of someone's listing, bundle listings into a collection, and add a collection's
// listings to a game in one go. Every write goes through the Cloud Functions.
import { GitFork, LibraryBig } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import type { GameDoc } from "../../../shared/types.ts";
import { isGameGm } from "../../../shared/gms.ts";
import { COLLECTION_MAX, forksAllowed, typeLabel, WORKSHOP_LICENSE, WORKSHOP_LICENSE_URL, type Listing, type PublicProfile } from "../../../shared/workshop.ts";
import { addToGameFn, db, friendlyError, publishCollectionFn } from "../../firebase.ts";
import { useAuth } from "../../api.ts";

type Row = Listing & { id: string };

/** Games this account runs, read once. */
function useGmGames(uid: string): { id: string; name: string }[] | null {
  const [games, setGames] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", uid))).then(
      (snap) => setGames(snap.docs.filter((d) => isGameGm(d.data() as GameDoc, uid)).map((d) => ({ id: d.id, name: (d.data() as GameDoc).name }))),
      () => setGames([]),
    );
  }, [uid]);
  return games;
}

/** "Forked from X by Y" on a fork, and "N forks" on an original. */
export function ForkLine({ l }: { l: Row }) {
  if (!l.forkOf && !l.forks) return null;
  return (
    <span className="muted small row wrap fork-line">
      <GitFork aria-hidden="true" className="inline-icon" />
      {l.forkOf && (
        <span>
          Forked from <Link to={`/workshop/${l.forkOf.listingId}`}>{l.forkOf.title}</Link> by {l.forkOf.creatorName}
        </span>
      )}
      {!!l.forks && (
        <span>
          {l.forks} fork{l.forks === 1 ? "" : "s"}
        </span>
      )}
    </span>
  );
}

/**
 * Fork: make your own version. Add the listing to a game you run (the panel above), change it there,
 * then publish it from Export and import, which credits the original.
 */
export function ForkPanel({ l, uid }: { l: Row; uid: string }) {
  const games = useGmGames(uid);
  const [gameId, setGameId] = useState("");
  useEffect(() => setGameId(games?.[0]?.id ?? ""), [games]);
  if (!l.visible || l.creatorUid === uid || l.type === "collection") return null;
  if (!forksAllowed(l)) return <p className="muted small">{l.creatorName} doesn't allow forks of this listing.</p>;
  return (
    <section className="panel stack fork-panel" aria-label="Fork this listing">
      <h3>
        <GitFork aria-hidden="true" className="inline-icon" /> Fork: publish your own version
      </h3>
      <p className="muted small">
        Add it to one of your games (above), change what you like, then publish it as a new listing. It says “Forked from {l.title} by {l.creatorName}”, and every copy credits you both.
      </p>
      {games && !games.length && <p className="muted small">You need a game you run to fork it in.</p>}
      {games && games.length > 0 && (
        <div className="row wrap">
          <select aria-label="Game to fork it in" value={gameId} onChange={(e) => setGameId(e.target.value)}>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <Link className="button-like" to={`/games/${gameId}/packages?forkOf=${l.id}`}>
            Publish my version…
          </Link>
        </div>
      )}
    </section>
  );
}

/** Put this listing in one of your collections, or start a new one with it. */
export function AddToCollection({ l, uid }: { l: Row; uid: string }) {
  const { user } = useAuth();
  const [mine, setMine] = useState<Row[] | null>(null);
  const [pick, setPick] = useState("");
  const [title, setTitle] = useState("");
  const [publicName, setPublicName] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    getDocs(query(collection(db, "workshop"), where("creatorUid", "==", uid))).then(
      (s) => setMine(s.docs.map((d) => ({ ...(d.data() as Listing), id: d.id })).filter((x) => x.type === "collection")),
      () => setMine([]),
    );
    void getDoc(doc(db, "publicProfiles", uid)).then(
      (s) => setPublicName((s.data() as PublicProfile | undefined)?.name || (user?.displayName.includes("@") ? "" : (user?.displayName ?? ""))),
      () => {},
    );
  }, [uid, user]);
  if (!l.visible || l.type === "collection" || !mine) return null;
  const target = mine.find((c) => c.id === pick);
  const entries = (c: Row) => (c.versions.at(-1)?.collection ?? c.collection ?? []).map((e) => e.listingId);
  const already = target ? entries(target).includes(l.id) : false;
  const save = async () => {
    setBusy(true);
    setNote("");
    try {
      const { data } = target
        ? await publishCollectionFn({
            listingId: target.id,
            title: target.pendingMeta?.title ?? target.title,
            description: target.pendingMeta?.description ?? target.description,
            tags: target.pendingMeta?.tags ?? target.tags,
            publicName,
            agree,
            unlisted: target.unlisted,
            changelog: `Added ${l.title}`,
            entries: [...entries(target), l.id],
          })
        : await publishCollectionFn({ title, description: "", tags: [], publicName, agree, entries: [l.id] });
      setNote(data.state === "pending" ? "Saved. An admin approves it before it shows." : "Saved.");
      setAgree(false);
    } catch (e) {
      setNote(friendlyError(e));
    }
    setBusy(false);
  };
  const full = target && entries(target).length >= COLLECTION_MAX;
  return (
    <details className="panel add-to-collection">
      <summary>
        <LibraryBig aria-hidden="true" className="inline-icon" /> Add to a collection
      </summary>
      <div className="stack">
        <p className="muted small">Collections bundle listings, yours or anyone's, into one page (“a full campaign start”). Each keeps its creator's credit.</p>
        <select aria-label="Collection" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">A new collection…</option>
          {mine.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        {!target && <input aria-label="New collection's title" placeholder="Collection title" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />}
        <input aria-label="Your public name" placeholder="Your public name" maxLength={40} value={publicName} onChange={(e) => setPublicName(e.target.value)} />
        <label className="row small">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            I publish this collection under{" "}
            <a href={WORKSHOP_LICENSE_URL} target="_blank" rel="noreferrer">
              {WORKSHOP_LICENSE}
            </a>{" "}
            and it follows the content rules.
          </span>
        </label>
        {already && <p className="muted small">It's in that collection already.</p>}
        {full && <p className="muted small">That collection is full ({COLLECTION_MAX} listings).</p>}
        <div className="row">
          <button type="button" className="go" disabled={busy || !agree || !publicName.trim() || (!target && !title.trim()) || already || !!full} onClick={save}>
            {busy ? "Saving…" : target ? `Add to ${target.title}` : "Make the collection"}
          </button>
          {note && (
            <span className="muted small" role="status">
              {note}
            </span>
          )}
        </div>
      </div>
    </details>
  );
}

/** A collection's page: its listings, each linked with its creator, and "Add all to a game". */
export function CollectionView({ l, uid, mine, onChange }: { l: Row; uid: string; mine: boolean; onChange: () => void }) {
  const games = useGmGames(uid);
  const [gameId, setGameId] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => setGameId(games?.[0]?.id ?? ""), [games]);
  const list = l.collection ?? l.versions.at(-1)?.collection ?? [];
  const addable = list.filter((e) => e.type !== "character");
  const addAll = async () => {
    setNote("");
    let added = 0;
    const failed: string[] = [];
    for (const [i, e] of addable.entries()) {
      setBusy(`Adding ${i + 1} of ${addable.length}…`);
      try {
        // Same names as things in the game are kept alongside, never written over.
        const { data } = await addToGameFn({ listingId: e.listingId, gameId, dryRun: true });
        await addToGameFn({ listingId: e.listingId, gameId, choices: Object.fromEntries(data.clashes.map((c) => [c.id, "both" as const])) });
        added++;
      } catch (err) {
        failed.push(`${e.title} (${friendlyError(err)})`);
      }
    }
    setBusy("");
    setNote(`Added ${added} of ${addable.length}.${failed.length ? ` Not added: ${failed.join("; ")}.` : ""}${list.length > addable.length ? " Player characters are added one at a time from their own pages." : ""}`);
  };
  const remove = async (listingId: string) => {
    setNote("");
    try {
      await publishCollectionFn({
        listingId: l.id,
        title: l.title,
        description: l.description,
        tags: l.tags,
        publicName: l.creatorName,
        agree: true,
        unlisted: l.unlisted,
        changelog: "Took a listing out",
        entries: list.map((e) => e.listingId).filter((id) => id !== listingId),
      });
      onChange();
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  return (
    <section className="stack collection-view">
      <h3>In this collection</h3>
      <ul className="plain collection-list">
        {list.map((e) => (
          <li key={e.listingId} className="row wrap">
            <span className="chip static">{typeLabel(e.type)}</span>
            <Link to={`/workshop/${e.listingId}`}>{e.title}</Link>
            <span className="muted small">by {e.creatorName}</span>
            {mine && list.length > 1 && (
              <button type="button" className="link small" onClick={() => remove(e.listingId)}>
                Take out
              </button>
            )}
          </li>
        ))}
      </ul>
      {l.visible && games && games.length > 0 && addable.length > 0 && (
        <div className="panel stack">
          <h3>Add all to a game</h3>
          <div className="row wrap">
            <select aria-label="Game" value={gameId} onChange={(e) => setGameId(e.target.value)}>
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="button" className="go" disabled={!!busy} onClick={addAll}>
              {busy || `Add all ${addable.length}`}
            </button>
          </div>
          <p className="muted small">Anything with the same name as something in your game is kept alongside it, never written over. To choose for each, add them one by one.</p>
        </div>
      )}
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
