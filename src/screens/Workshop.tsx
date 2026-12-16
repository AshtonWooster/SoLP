// The public Workshop (shared/workshop.ts): browse and search, a listing's page with Add to game,
// ratings, comments and reports, your own listings, a creator's page, and the Admin page. Everything
// here reads Firestore; every write goes through a Cloud Function (functions/src/workshop.ts).
// Lists load titles and counts only: a card is one listing document, never its package.
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where, type QueryConstraint, type QueryDocumentSnapshot } from "firebase/firestore";
import { countsLine, type ClashChoice } from "../../shared/packages.ts";
import type { GameDoc } from "../../shared/types.ts";
import { playersCanAddWorkshopCharacters } from "../../shared/types.ts";
import { ListingGear } from "../components/creator/LoadGear.tsx";
import { GEAR_LISTING_TYPES } from "../../shared/loadGear.ts";
import {
  badgeFor,
  commentPage,
  COMMENT_PAGE,
  REPORT_REASONS,
  searchWord,
  typeLabel,
  WORKSHOP_LICENSE,
  WORKSHOP_LICENSE_URL,
  WORKSHOP_TYPES,
  SUBTYPES,
  inSection,
  type AddResult,
  type Listing,
  type ModerationInput,
  type PublicProfile,
  type WorkshopComment,
  type WorkshopReport,
  type WorkshopType,
} from "../../shared/workshop.ts";
import { useAuth } from "../api.ts";
import { CreatorBadge } from "../components/workshop/CreatorBadge.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { addToGameFn, auth, commentOnListingFn, db, deleteCommentFn, friendlyError, moderateFn, rateListingFn, reportListingFn, updateListingFn } from "../firebase.ts";
import { PageLoader, InlineLoader, Skeleton } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { WhatsInside } from "../components/workshop/WhatsInside.tsx";
import { ClashList, ReusedLine } from "../components/workshop/ClashList.tsx";
import { ListingPreview } from "../components/workshop/ListingPreview.tsx";
import { Plus } from "lucide-react";
import { PublishStart } from "../components/workshop/PublishStart.tsx";
import { AddToCollection, CollectionView, ForkLine, ForkPanel } from "../components/workshop/ForksAndCollections.tsx";

type Row = Listing & { id: string };
const rows = (snap: { docs: { id: string; data(): unknown }[] }): Row[] => snap.docs.map((d) => ({ ...(d.data() as Listing), id: d.id }));

const SORTS = [
  { key: "adds", label: "Popular" },
  { key: "createdAt", label: "Newest" },
  { key: "ratingAvg", label: "Top rated" },
  { key: "updatedAt", label: "Recently updated" },
] as const;

/** Whether this account holds the admin claim (set by `npm run admin`); refreshes the sign-in to see a new one. */
function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    void auth.currentUser?.getIdTokenResult(true).then(
      (t) => setAdmin(t.claims.admin === true),
      () => {},
    );
  }, []);
  return admin;
}

const date = (at: number) => new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const ranks = (l: Pick<Listing, "rankMin" | "rankMax">) => (l.rankMin === undefined ? "" : l.rankMin === l.rankMax ? `Rank ${l.rankMin}` : `Rank ${l.rankMin}–${l.rankMax}`);

function Stars({ value, count }: { value: number; count: number }) {
  if (!count) return <span className="muted small">No ratings</span>;
  return (
    <span className="small" title={`${value.toFixed(1)} out of 5 from ${count} rating${count === 1 ? "" : "s"}`}>
      <span className="stars">★</span> {value.toFixed(1)} <span className="muted">({count})</span>
    </span>
  );
}

function WorkshopHeader({ admin, children, onPublish }: { admin: boolean; children?: React.ReactNode; onPublish?: () => void }) {
  return (
    <div className="row wrap workshop-head">
      <h1>
        <Link to="/workshop">Workshop</Link>
      </h1>
      {children}
      <span className="grow" />
      {onPublish && (
        <button type="button" className="go workshop-publish" onClick={onPublish} title="Upload something you made to the Workshop">
          <Plus aria-hidden="true" /> Publish
        </button>
      )}
      <Link to="/workshop/mine">My listings</Link>
      {admin && (
        <Link to="/workshop/admin" className="chip active">
          Admin
        </Link>
      )}
    </div>
  );
}

function ListingCard({ l }: { l: Row }) {
  return (
    <li>
      <Link to={`/workshop/${l.id}`} className="workshop-card">
        <ListingPreview l={l} />
        <span className="workshop-card-body">
          <strong>{l.title}</strong>
          <span className="muted small">
            by {l.creatorName} <CreatorBadge badge={l.creatorBadge} />
          </span>
          <span className="row wrap small">
            <span className="chip static">{typeLabel(l.type)}</span>
            {ranks(l) && <span className="muted">{ranks(l)}</span>}
          </span>
          {l.builds && l.builds.length > 0 && (
            // The builds a set of effects makes, from its creator's build tags (shared/facets.ts).
            <span className="row wrap small workshop-builds" aria-label="Builds">
              {l.builds.slice(0, 4).map((b) => (
                <span key={b.tag} className="build-tag">
                  #{b.tag} <span className="muted">{b.n}</span>
                </span>
              ))}
            </span>
          )}
          <span className="row wrap small">
            <Stars value={l.ratingAvg} count={l.ratingCount} />
            <span className="muted">
              {l.adds} add{l.adds === 1 ? "" : "s"} · {date(l.updatedAt)}
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

// ---- Browse ----

export function WorkshopBrowse() {
  const admin = useIsAdmin();
  const { user } = useAuth();
  const [publishing, setPublishing] = useState(() => new URLSearchParams(location.search).has("publish"));
  const [tab, setTab] = useState<WorkshopType | "all">("all");
  // A narrower kind within the tab (Passives within Effects, Armor within Weapons & Armor).
  const [sub, setSub] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]["key"]>("adds");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [automated, setAutomated] = useState(false);
  const [rank, setRank] = useState(0);
  const [list, setList] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setList(null);
    setError("");
    const word = searchWord(search);
    // Firestore finds one word at a time; the kind filter then applies to what came back.
    const parts: QueryConstraint[] = word
      ? [where("listed", "==", true), where("words", "array-contains", word), orderBy("updatedAt", "desc"), limit(60)]
      : [where("listed", "==", true), ...(tab === "all" ? [] : [where("type", "==", tab)]), ...(tab !== "all" && sub ? [where("subtypes", "array-contains", sub)] : []), orderBy(sort, "desc"), limit(40)];
    // Listings whose creator also put them under this tab (ListingVersion.sections) come from a second query.
    const also: QueryConstraint[] | undefined =
      word || tab === "all" ? undefined : [where("listed", "==", true), where("sections", "array-contains", sub ? `${tab}:${sub}` : tab), orderBy(sort, "desc"), limit(40)];
    Promise.all([getDocs(query(collection(db, "workshop"), ...parts)), also ? getDocs(query(collection(db, "workshop"), ...also)) : null]).then(
      ([snap, more]) => {
        const got = rows(snap);
        const extra = more ? rows(more).filter((r) => !got.some((g) => g.id === r.id)) : [];
        const key = word ? "updatedAt" : sort;
        setList(extra.length ? [...got, ...extra].sort((a, b) => Number(b[key] ?? 0) - Number(a[key] ?? 0)) : got);
      },
      (err) => setError(friendlyError(err)),
    );
  }, [tab, sub, sort, search]);
  const subtypes = tab === "all" ? undefined : SUBTYPES[tab];
  const shown = (list ?? []).filter(
    (l) => (!search || tab === "all" || inSection(l, tab, sub)) && (!automated || l.automated) && (!rank || (l.rankMin !== undefined && l.rankMin <= rank && (l.rankMax ?? 0) >= rank)),
  );
  const go = (e: FormEvent) => {
    e.preventDefault();
    setSearch(q);
  };
  return (
    <>
      <TopBar />
      <main className="workshop-page">
        <WorkshopHeader admin={admin} onPublish={() => setPublishing(true)} />
        {publishing && user && <PublishStart uid={user.id} onClose={() => setPublishing(false)} />}
        <p className="muted">Maps, characters, encounters and more that people made and shared. Add anything to a game you run. Everything here is free to use under {WORKSHOP_LICENSE}.</p>
        <div className="row tabs" role="tablist">
          {[{ key: "all" as const, label: "All" }, ...WORKSHOP_TYPES].map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => (setTab(t.key), setSub(""))}>
              {t.label}
            </button>
          ))}
        </div>
        {subtypes && (
          <div className="row wrap workshop-subtypes" role="group" aria-label={`Kinds of ${WORKSHOP_TYPES.find((t) => t.key === tab)?.label.toLowerCase()}`}>
            {[{ key: "", label: "All" }, ...subtypes].map((t) => (
              <button key={t.key} type="button" className={"chip" + (sub === t.key ? " active" : "")} aria-pressed={sub === t.key} onClick={() => setSub(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <form className="row wrap workshop-filters" onSubmit={go}>
          <input type="search" placeholder="Search titles and tags" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          <button type="submit">Search</button>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort" disabled={!!searchWord(search)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <select value={rank} onChange={(e) => setRank(Number(e.target.value))} aria-label="Rank">
            <option value={0}>Any Rank</option>
            {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((r) => (
              <option key={r} value={r}>
                Rank {r}
              </option>
            ))}
          </select>
          <label className="row">
            <input type="checkbox" checked={automated} onChange={(e) => setAutomated(e.target.checked)} />
            Works with automated effects
          </label>
        </form>
        {error && <p className="error">{error}</p>}
        {!list && !error && <Skeleton rows={6} kind="card" />}
        {list && !shown.length && <p className="muted">Nothing here yet.</p>}
        <ul className="plain workshop-grid">
          {shown.map((l) => (
            <ListingCard key={l.id} l={l} />
          ))}
        </ul>
      </main>
    </>
  );
}

// ---- A listing ----

interface GameChoice {
  id: string;
  name: string;
  gm: boolean;
  game: GameDoc;
}

export function WorkshopListing() {
  const { listingId = "" } = useParams();
  const { user } = useAuth();
  const admin = useIsAdmin();
  const navigate = useNavigate();
  const [l, setL] = useState<Row | null | undefined>(undefined);
  const [comments, setComments] = useState<(WorkshopComment & { id: string })[]>([]);
  // Newest COMMENT_PAGE comments first; "Show older comments" reads the next page (hosting #5).
  const [olderCursor, setOlderCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [myStars, setMyStars] = useState(0);
  const [note, setNote] = useState("");
  const load = () => {
    getDoc(doc(db, "workshop", listingId)).then(
      (s) => setL(s.exists() ? { ...(s.data() as Listing), id: s.id } : null),
      () => setL(null),
    );
    loadComments();
  };
  const loadComments = (after?: QueryDocumentSnapshot) => {
    const parts: QueryConstraint[] = [orderBy("at", "desc"), ...(after ? [startAfter(after)] : []), limit(COMMENT_PAGE + 1)];
    getDocs(query(collection(db, "workshop", listingId, "comments"), ...parts)).then(
      (s) => {
        const { page, older } = commentPage(s.docs);
        const rows = page.map((d) => ({ ...(d.data() as WorkshopComment), id: d.id }));
        setComments((prev) => (after ? [...rows, ...prev] : rows));
        setOlderCursor(older ? page[0] : null);
      },
      () => {
        if (!after) setComments([]);
        setOlderCursor(null);
      },
    );
  };
  useEffect(load, [listingId]);
  useEffect(() => {
    if (!user) return;
    void getDoc(doc(db, "workshopRatings", `${listingId}_${user.id}`)).then(
      (s) => setMyStars(Number(s.data()?.stars ?? 0)),
      () => {},
    );
  }, [listingId, user]);
  if (l === undefined) return <PageLoader />;
  if (!l) {
    return (
      <>
        <TopBar />
        <main className="workshop-page">
          <WorkshopHeader admin={admin} />
          <p className="error">This listing isn't available. It may have been removed or hidden.</p>
        </main>
      </>
    );
  }
  const mine = l.creatorUid === user?.id;
  const act = async (f: () => Promise<unknown>, done?: string) => {
    setNote("");
    try {
      await f();
      if (done) setNote(done);
      load();
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  const rate = (stars: number) => act(async () => (await rateListingFn({ listingId, stars }), setMyStars(stars)));
  const pendingVersion = l.versions.filter((v) => v.state === "pending").at(-1);
  const rejected = l.versions.filter((v) => v.state === "rejected").at(-1);
  return (
    <>
      <TopBar />
      <main className="workshop-page">
        <WorkshopHeader admin={admin} />
        {(mine || admin) && (pendingVersion || l.hidden || (rejected && rejected.n === l.latest)) && (
          <div className="panel stack workshop-status">
            {pendingVersion && <p>Version {pendingVersion.n} is waiting for an admin to approve it.{!l.version ? " Nobody else can see this listing until then." : ""}</p>}
            {rejected && rejected.n === l.latest && <p className="error">Version {rejected.n} was turned down: {rejected.reason}</p>}
            {l.hidden && <p className="error">An admin hid this listing. Copies already added to games stay.</p>}
          </div>
        )}
        <article className="workshop-listing">
          <div className="workshop-hero">
            <ListingPreview l={l} big />
            <div className="stack">
              <h2>{l.title}</h2>
              <span>
                by <Link to={`/workshop/creator/${l.creatorUid}`}>{l.creatorName}</Link> <CreatorBadge badge={l.creatorBadge} />
              </span>
              <span className="row wrap small">
                <span className="chip static">{typeLabel(l.type)}</span>
                {ranks(l) && <span className="muted">{ranks(l)}</span>}
                {l.automated && <span className="chip static">Automated effects</span>}
                {l.unlisted && <span className="chip static">Unlisted</span>}
              </span>
              <ForkLine l={l} />
              <RequiresLine l={l} />
              <span className="row wrap small">
                <Stars value={l.ratingAvg} count={l.ratingCount} />
                <span className="muted">
                  {l.adds} add{l.adds === 1 ? "" : "s"} · version {l.version || l.latest} · updated {date(l.updatedAt)}
                </span>
              </span>
              <span className="muted small">
                License:{" "}
                <a href={WORKSHOP_LICENSE_URL} target="_blank" rel="noreferrer">
                  {WORKSHOP_LICENSE}
                </a>
                . Free to use, copy and change, not commercially, with credit. Every copy you add says "From the Workshop, by {l.creatorName}".
              </span>
            </div>
          </div>
          {l.description && <p className="workshop-description">{l.description}</p>}
          {l.tags.length > 0 && (
            <p className="row wrap small">
              {l.tags.map((t) => (
                <span key={t} className="chip static">
                  #{t}
                </span>
              ))}
            </p>
          )}
          {l.type === "collection" ? (
            <CollectionView l={l} uid={user?.id ?? ""} mine={mine} onChange={load} />
          ) : (
            <>
              {user && <AddToGame listing={l} uid={user.id} />}
          <WhatsInside lines={l.version ? l.contents : (l.versions.at(-1)?.contents ?? [])} builds={l.version ? l.builds : l.versions.at(-1)?.builds} />
              {user && <ForkPanel l={l} uid={user.id} />}
              {user && <AddToCollection l={l} uid={user.id} />}
            </>
          )}
          <section className="stack">
            <h3>Versions</h3>
            <ul className="plain small workshop-versions">
              {[...l.versions]
                .reverse()
                .filter((v) => mine || admin || v.state === "public")
                .map((v) => (
                  <li key={v.n}>
                    <strong>Version {v.n}</strong> <span className="muted">{date(v.at)}</span>
                    {v.state !== "public" && <span className="chip static">{v.state === "pending" ? "Pending" : "Turned down"}</span>}
                    {v.changelog && <div>{v.changelog}</div>}
                  </li>
                ))}
            </ul>
          </section>
          {!mine && l.visible && (
            <section className="row wrap" aria-label="Your rating">
              <span>Your rating:</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className={`star-button ${n <= myStars ? "on" : ""}`} aria-label={`${n} star${n === 1 ? "" : "s"}`} aria-pressed={n <= myStars} onClick={() => rate(n === myStars ? 0 : n)}>
                  ★
                </button>
              ))}
            </section>
          )}
          {mine && <CreatorControls l={l} onChange={load} onDeleted={() => navigate("/workshop/mine")} />}
          {admin && <AdminControls l={l} onChange={load} />}
          <Comments l={l} uid={user?.id ?? ""} admin={admin} comments={comments} onChange={load} onOlder={olderCursor ? () => loadComments(olderCursor) : undefined} />
          {!mine && <ReportButton listingId={l.id} />}
          {note && (
            <p className="muted" role="status">
              {note}
            </p>
          )}
        </article>
      </main>
    </>
  );
}

/** The listings this one needs, which come along when it's added. */
function RequiresLine({ l }: { l: Row }) {
  const shown = l.versions.find((v) => v.n === (l.version || l.latest));
  const needs = shown?.requires ?? [];
  if (!needs.length) return null;
  return (
    <span className="small workshop-requires">
      Needs{" "}
      {needs.map((r, i) => (
        <span key={r.listingId}>
          {i ? ", " : ""}
          <Link to={`/workshop/${r.listingId}`}>{r.title}</Link> <span className="muted">by {r.creatorName}</span>
        </span>
      ))}
      <span className="muted">, added along with it.</span>
    </span>
  );
}

/** Picks a game, shows what clashes, and adds. A character goes to a player (or to you, as a player). */
function AddToGame({ listing, uid }: { listing: Row; uid: string }) {
  const [games, setGames] = useState<GameChoice[] | null>(null);
  const [gameId, setGameId] = useState("");
  const [forUid, setForUid] = useState("");
  const [look, setLook] = useState<AddResult | null>(null);
  const [choices, setChoices] = useState<Record<string, ClashChoice>>({});
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [had, setHad] = useState<Record<string, number>>({});
  const character = listing.type === "character";
  // Weapons, Armor and Augments in it load onto your sheet in a game you play in (shared/loadGear.ts).
  const gearType = GEAR_LISTING_TYPES.includes(listing.type);
  useEffect(() => {
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", uid))).then(
      async (snap) => {
        const all = snap.docs.map((d) => ({ id: d.id, name: (d.data() as GameDoc).name, gm: isGameGm(d.data() as GameDoc, uid), game: d.data() as GameDoc }));
        // A player adds a character for themselves where the GM allows it; the GM adds anything.
        const can = all.filter((g) => g.gm || (character && playersCanAddWorkshopCharacters(g.game)) || (gearType && g.game.members[uid]?.role === "player"));
        setGames(can);
        if (can.length) setGameId(can[0].id);
        // Which version your games already have, for "update available".
        const versions: Record<string, number> = {};
        for (const g of can.filter((x) => x.gm).slice(0, 20)) {
          const added = (await getDoc(doc(db, "games", g.id, "gm", "workshop")).catch(() => null))?.data()?.added?.[listing.id];
          if (added) versions[g.id] = added.version;
        }
        setHad(versions);
      },
      () => setGames([]),
    );
  }, [uid, character, gearType, listing.id]);
  const game = games?.find((g) => g.id === gameId);
  const players = game ? Object.entries(game.game.members).filter(([id, m]) => m.role === "player" && !isGameGm(game.game, id)) : [];
  const target = character ? (game?.gm ? forUid : uid) : "";
  useEffect(() => {
    setLook(null);
    setChoices({});
    setReplace(false);
  }, [gameId, forUid]);
  if (!games) return null;
  if (!games.length) {
    return (
      <section className="panel stack">
        <h3>Add to a game</h3>
        <p className="muted">
          {character ? "You can add this to a game you run, or as your own character where the GM allows it." : "You can add this to a game you run."}
          {gearType && " Its Weapons, Armor and Augments load onto your sheet in any game you play in."} Create or join a game from the front page first.
        </p>
      </section>
    );
  }
  const call = async (dryRun: boolean) => {
    setNote("");
    setBusy(dryRun ? "Looking…" : "Adding…");
    try {
      const { data } = await addToGameFn({ listingId: listing.id, gameId, dryRun, choices, forUid: target || undefined, replaceSheet: replace });
      if (dryRun) setLook(data);
      else {
        const c = data.counts;
        setNote(`Added to ${game?.name}${c ? `: ${countsLine(c)}` : ""}.${character ? " The character is on that player's sheet." : ""}`);
        setLook(null);
        setHad({ ...had, [gameId]: data.version });
      }
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy("");
  };
  const version = listing.version || listing.latest;
  return (
    <section className="panel stack workshop-add" aria-label="Add to a game">
      <h3>Add to a game</h3>
      <div className="row wrap">
        <select value={gameId} onChange={(e) => setGameId(e.target.value)} aria-label="Game">
          {games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
              {g.gm ? "" : character && playersCanAddWorkshopCharacters(g.game) ? " (as your character)" : " (onto your sheet)"}
            </option>
          ))}
        </select>
        {character && game?.gm && (
          <select value={forUid} onChange={(e) => setForUid(e.target.value)} aria-label="Player">
            <option value="">Give it to…</option>
            {players.map(([id, m]) => (
              <option key={id} value={id}>
                {m.displayName}
              </option>
            ))}
          </select>
        )}
        {(game?.gm || (character && playersCanAddWorkshopCharacters(game?.game))) && (
          <button type="button" onClick={() => call(true)} disabled={!!busy || (character && !target)}>
            {busy === "Looking…" ? busy : character && !game?.gm ? "Check (whole character)" : "Check"}
          </button>
        )}
      </div>
      {game && !game.gm && gearType && (
        <div className="workshop-gear">
          <h4>Load gear onto your sheet</h4>
          <ListingGear gameId={game.id} forUid={uid} isGm={false} listing={{ id: listing.id, title: listing.title }} />
        </div>
      )}
      {had[gameId] !== undefined && (
        <p className="muted small">{had[gameId] < version ? `This game has version ${had[gameId]}. Version ${version} is out: add it again to take it (your copies stay as they are until you do).` : `This game has the latest version already.`}</p>
      )}
      {look && (
        <div className="stack">
          {(look.needs?.length ?? 0) > 0 && (
            <p className="small workshop-needs">
              <strong>Also adds what it needs:</strong> {look.needs!.map((n) => n.title + (n.again ? " (again, for what's missing)" : "")).join(", ")}
            </p>
          )}
          <ReusedLine reused={look.reused ?? []} />
          {look.clashes.length > 0 &&
            (game?.gm ? (
              <ClashList clashes={look.clashes} choices={choices} onChoose={(id, ch) => setChoices({ ...choices, [id]: ch })} />
            ) : (
              <p className="muted small">Effects and items the game has by these names already are used instead.</p>
            ))}
          {look.sheetExists && (
            <label className="row">
              <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
              {game?.gm ? "That player has a character already. Replace it." : "You have a character in this game already. Replace it."}
            </label>
          )}
          <div className="row">
            <span className="muted small">Version {look.version}. Your copy won't change when the creator updates the listing.</span>
            <span className="grow" />
            <button type="button" className="go" onClick={() => call(false)} disabled={!!busy || (look.sheetExists && !replace)}>
              {busy === "Adding…" ? busy : "Add to game"}
            </button>
          </div>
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

function CreatorControls({ l, onChange, onDeleted }: { l: Row; onChange: () => void; onDeleted: () => void }) {
  const [note, setNote] = useState("");
  const [sure, setSure] = useState(false);
  const set = async (patch: { unlisted?: boolean; commentsOff?: boolean; allowForks?: boolean; delete?: boolean }) => {
    setNote("");
    try {
      await updateListingFn({ listingId: l.id, ...patch });
      if (patch.delete) onDeleted();
      else onChange();
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  return (
    <section className="panel stack" aria-label="Your listing">
      <h3>Your listing</h3>
      <label className="row">
        <input type="checkbox" checked={l.unlisted} onChange={(e) => set({ unlisted: e.target.checked })} />
        Unlisted: only people with the link can find it
      </label>
      <label className="row">
        <input type="checkbox" checked={l.commentsOff} onChange={(e) => set({ commentsOff: e.target.checked })} />
        Turn comments off
      </label>
      {l.type !== "collection" && (
        <label className="row">
          <input type="checkbox" checked={l.allowForks !== false} onChange={(e) => set({ allowForks: e.target.checked })} />
          Allow forks: others can publish their own version, crediting you
        </label>
      )}
      <p className="muted small">
        {l.type === "collection"
          ? "To add a listing, open it and use Add to a collection. Take one out from the list above."
          : `To publish a new version, open Export and import in your game, tick what goes in, and pick "Update ${l.title}".`}
      </p>
      <div className="row">
        {sure ? (
          <>
            <span className="small">Delete it for good? Copies in games stay.</span>
            <button type="button" onClick={() => setSure(false)}>
              Keep it
            </button>
            <button type="button" className="danger" onClick={() => set({ delete: true })}>
              Delete
            </button>
          </>
        ) : (
          <button type="button" className="danger" onClick={() => setSure(true)}>
            Delete listing
          </button>
        )}
      </div>
      {note && <p className="error">{note}</p>}
    </section>
  );
}

function AdminControls({ l, onChange }: { l: Row; onChange: () => void }) {
  const [note, setNote] = useState("");
  const [trusted, setTrusted] = useState<boolean | null>(null);
  useEffect(() => {
    void getDoc(doc(db, "publicProfiles", l.creatorUid)).then((s) => setTrusted((s.data() as PublicProfile | undefined)?.trusted === true), () => {});
  }, [l.creatorUid]);
  const run = async (input: ModerationInput) => {
    setNote("");
    try {
      await moderateFn(input);
      if (input.action === "trust" || input.action === "untrust") setTrusted(input.action === "trust");
      onChange();
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  return (
    <section className="panel stack admin-controls" aria-label="Admin">
      <h3>Admin</h3>
      <PendingVersions l={l} onChange={onChange} />
      <div className="row wrap">
        <button type="button" onClick={() => run({ action: l.hidden ? "unhide" : "hide", listingId: l.id })}>
          {l.hidden ? "Unhide" : "Hide from everyone"}
        </button>
        {trusted !== null && (
          <button type="button" onClick={() => run({ action: trusted ? "untrust" : "trust", uid: l.creatorUid })}>
            {trusted ? `Stop trusting ${l.creatorName}` : `Trust ${l.creatorName} (no approval needed)`}
          </button>
        )}
      </div>
      {note && <p className="error">{note}</p>}
    </section>
  );
}

function PendingVersions({ l, onChange }: { l: Row; onChange: () => void }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const pending = l.versions.filter((v) => v.state === "pending");
  if (!pending.length) return null;
  const run = async (input: ModerationInput) => {
    setNote("");
    try {
      await moderateFn(input);
      onChange();
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  return (
    <div className="stack">
      {pending.map((v) => (
        <div key={v.n} className="stack pending-version">
          <strong>
            Version {v.n}, waiting since {date(v.at)}
          </strong>
          <span className="small">{v.summary}</span>
          <span className="muted small">{v.contents.map((c) => c.name).join(", ")}</span>
          {v.changelog && <span className="small">Changes: {v.changelog}</span>}
          {v.thumb && <img className="pending-thumb" src={v.thumb} alt="Thumbnail" />}
          {v.preview && (
            <span className="pending-thumb">
              <ListingPreview l={{ preview: v.preview, type: l.type, contents: v.contents }} />
            </span>
          )}
          <div className="row wrap">
            <button type="button" className="go" onClick={() => run({ action: "approve", listingId: l.id, n: v.n })}>
              Approve
            </button>
            <input placeholder="Reason for turning it down" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
            <button type="button" disabled={!reason.trim()} onClick={() => run({ action: "reject", listingId: l.id, n: v.n, reason })}>
              Turn down
            </button>
          </div>
        </div>
      ))}
      {note && <p className="error">{note}</p>}
    </div>
  );
}

function Comments({
  l,
  uid,
  admin,
  comments,
  onChange,
  onOlder,
}: {
  l: Row;
  uid: string;
  admin: boolean;
  comments: (WorkshopComment & { id: string })[];
  onChange: () => void;
  /** Reads the next older page; missing when there are none. */
  onOlder?: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote("");
    try {
      await commentOnListingFn({ listingId: l.id, text });
      setText("");
      onChange();
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy(false);
  };
  const remove = async (commentId: string) => {
    try {
      await deleteCommentFn({ listingId: l.id, commentId });
      onChange();
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  return (
    <section className="stack" aria-label="Comments">
      <h3>Comments{l.comments ? ` (${l.comments})` : ""}</h3>
      {l.commentsOff && <p className="muted">Comments are off for this listing.</p>}
      {onOlder && (
        <button type="button" className="link small workshop-older" onClick={onOlder}>
          Show older comments
        </button>
      )}
      <ul className="plain workshop-comments">
        {comments.map((c) => (
          <li key={c.id} className={c.creator ? "by-creator" : ""}>
            <div className="row small">
              <strong>{c.name}</strong>
              <CreatorBadge badge={c.badge} />
              {c.creator && <span className="chip static">Creator</span>}
              <span className="muted">{date(c.at)}</span>
              <span className="grow" />
              {(c.by === uid || l.creatorUid === uid || admin) && (
                <button type="button" className="link small" onClick={() => remove(c.id)}>
                  Remove
                </button>
              )}
              {c.by !== uid && <ReportButton listingId={l.id} commentId={c.id} small />}
            </div>
            <p>{c.text}</p>
          </li>
        ))}
      </ul>
      {!l.commentsOff && l.visible && (
        <form className="stack" onSubmit={send}>
          <textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={l.creatorUid === uid ? "Reply as the creator" : "Say thanks, ask a question, share how it went"} aria-label="Comment" />
          <div className="row">
            <span className="grow" />
            <button type="submit" disabled={busy || !text.trim()}>
              {busy ? "Posting…" : "Post"}
            </button>
          </div>
        </form>
      )}
      {note && <p className="error">{note}</p>}
    </section>
  );
}

function ReportButton({ listingId, commentId, small }: { listingId: string; commentId?: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  if (!open) {
    return (
      <button type="button" className={`link ${small ? "small" : ""}`} onClick={() => setOpen(true)}>
        {note || "Report"}
      </button>
    );
  }
  const send = async () => {
    try {
      await reportListingFn({ listingId, commentId, reason, text });
      setNote("Reported. Thanks.");
      setOpen(false);
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  return (
    <div className="panel stack report-box">
      <strong>Report {commentId ? "this comment" : "this listing"}</strong>
      <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
        <option value="">Why?</option>
        {REPORT_REASONS.map((r) => (
          <option key={r.key} value={r.key}>
            {r.label}
          </option>
        ))}
      </select>
      <textarea rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Anything an admin should know (for a copyright claim: what you own)" />
      <div className="row">
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <span className="grow" />
        <button type="button" className="go" disabled={!reason} onClick={send}>
          Send report
        </button>
      </div>
      {note && <p className="error">{note}</p>}
    </div>
  );
}

// ---- Your listings, a creator's page ----

export function WorkshopMine() {
  const { user } = useAuth();
  const admin = useIsAdmin();
  const [list, setList] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!user) return;
    getDocs(query(collection(db, "workshop"), where("creatorUid", "==", user.id), orderBy("updatedAt", "desc"), limit(100))).then(
      (s) => setList(rows(s)),
      (err) => setError(friendlyError(err)),
    );
  }, [user]);
  const state = (l: Row) => (l.hidden ? "Hidden by an admin" : l.pending ? "Pending approval" : !l.version ? "Turned down" : l.unlisted ? "Unlisted" : "Public");
  return (
    <>
      <TopBar />
      <main className="workshop-page">
        <WorkshopHeader admin={admin} />
        <h2>My listings</h2>
        <p className="muted">To publish something, open Export and import in a game you run and pick Publish to Workshop. Players publish their character from their sheet, where the GM allows it.</p>
        {error && <p className="error">{error}</p>}
        {list?.length === 0 && <p className="muted">You haven't published anything yet.</p>}
        <ul className="plain mine-list">
          {list?.map((l) => (
            <li key={l.id} className="row wrap">
              <Link to={`/workshop/${l.id}`}>{l.title}</Link>
              <span className="chip static">{state(l)}</span>
              <span className="muted small">
                {typeLabel(l.type)} · version {l.latest} · {l.adds} adds
              </span>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}

export function WorkshopCreator() {
  const { uid = "" } = useParams();
  const admin = useIsAdmin();
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(undefined);
  const [list, setList] = useState<Row[]>([]);
  useEffect(() => {
    void getDoc(doc(db, "publicProfiles", uid)).then((s) => setProfile((s.data() as PublicProfile | undefined) ?? null), () => setProfile(null));
    void getDocs(query(collection(db, "workshop"), where("creatorUid", "==", uid), where("listed", "==", true), orderBy("updatedAt", "desc"), limit(60))).then(
      (s) => setList(rows(s)),
      () => setList([]),
    );
  }, [uid]);
  return (
    <>
      <TopBar />
      <main className="workshop-page">
        <WorkshopHeader admin={admin} />
        {profile === null && <p className="error">No such creator.</p>}
        {profile && (
          <>
            <h2>
              {profile.name} <CreatorBadge badge={badgeFor(profile)} />
            </h2>
            <p className="muted">
              {list.length} listing{list.length === 1 ? "" : "s"} · added to {profile.adds ?? 0} game{profile.adds === 1 ? "" : "s"}
            </p>
          </>
        )}
        <ul className="plain workshop-grid">
          {list.map((l) => (
            <ListingCard key={l.id} l={l} />
          ))}
        </ul>
      </main>
    </>
  );
}

// ---- Admin ----

export function WorkshopAdmin() {
  const admin = useIsAdmin();
  const [pending, setPending] = useState<Row[] | null>(null);
  const [hidden, setHidden] = useState<Row[]>([]);
  const [reports, setReports] = useState<(WorkshopReport & { id: string })[]>([]);
  const [error, setError] = useState("");
  const load = () => {
    getDocs(query(collection(db, "workshop"), where("pending", "==", true), orderBy("updatedAt", "desc"), limit(50))).then(
      (s) => setPending(rows(s)),
      (err) => setError(friendlyError(err)),
    );
    getDocs(query(collection(db, "workshop"), where("hidden", "==", true), orderBy("updatedAt", "desc"), limit(50))).then((s) => setHidden(rows(s)), () => {});
    getDocs(query(collection(db, "reports"), where("open", "==", true), orderBy("at", "desc"), limit(100))).then(
      (s) => setReports(s.docs.map((d) => ({ ...(d.data() as WorkshopReport), id: d.id }))),
      () => {},
    );
  };
  useEffect(() => {
    if (admin) load();
  }, [admin]);
  const close = async (reportId: string) => {
    try {
      await moderateFn({ action: "closeReport", reportId });
      load();
    } catch (err) {
      setError(friendlyError(err));
    }
  };
  const reasons = useMemo(() => Object.fromEntries(REPORT_REASONS.map((r) => [r.key, r.label])), []);
  return (
    <>
      <TopBar />
      <main className="workshop-page">
        <WorkshopHeader admin={admin} />
        <h2>Admin</h2>
        {!admin && <p className="muted">Only Workshop admins can see this page. Ashton appoints admins with npm run admin.</p>}
        {error && <p className="error">{error}</p>}
        {admin && (
          <>
            <section className="stack">
              <h3>Waiting for approval{pending?.length ? ` (${pending.length})` : ""}</h3>
              {pending?.length === 0 && <p className="muted">Nothing waiting.</p>}
              {pending?.map((l) => (
                <div key={l.id} className="panel stack">
                  <div className="row wrap">
                    <Link to={`/workshop/${l.id}`}>
                      <strong>{l.pendingMeta?.title ?? l.title}</strong>
                    </Link>
                    <span className="muted small">
                      by {l.creatorName} · {typeLabel(l.pendingMeta?.type ?? l.type)}
                    </span>
                  </div>
                  {(l.pendingMeta?.description ?? l.description) && <p className="small">{l.pendingMeta?.description ?? l.description}</p>}
                  <PendingVersions l={l} onChange={load} />
                </div>
              ))}
            </section>
            <section className="stack">
              <h3>Reports{reports.length ? ` (${reports.length})` : ""}</h3>
              {!reports.length && <p className="muted">No open reports.</p>}
              <ul className="plain stack">
                {reports.map((r) => (
                  <li key={r.id} className="panel row wrap">
                    <Link to={`/workshop/${r.listingId}`}>{r.title}</Link>
                    <span className="chip static">{reasons[r.reason]}</span>
                    {r.commentId && <span className="muted small">a comment</span>}
                    <span className="small grow">{r.text}</span>
                    <span className="muted small">{date(r.at)}</span>
                    <button type="button" onClick={() => close(r.id)}>
                      Close
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="stack">
              <h3>Hidden</h3>
              {!hidden.length && <p className="muted">Nothing hidden.</p>}
              <ul className="plain">
                {hidden.map((l) => (
                  <li key={l.id}>
                    <Link to={`/workshop/${l.id}`}>{l.title}</Link> <span className="muted small">by {l.creatorName}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </>
  );
}
