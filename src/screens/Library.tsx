import { discordOn } from "../../shared/discord.ts";
import { postToDiscord } from "../discord.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ChevronLeft, Upload } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { Character } from "../../shared/character.ts";
import { LIBRARY_KINDS, type LibraryEntry, type LibraryKind, parentOf, partyCanEdit, STARTER_FOLDERS } from "../../shared/library.ts";
import {
  allTags,
  CAMPAIGN_SHELVES,
  entriesAt,
  inboundCounts,
  type LibraryPlace,
  type LibrarySort,
  placeKey,
  placeOf,
  recentEntries,
  type SharedFilter,
  shelfCounts,
} from "../../shared/libraryBrowse.ts";
import { ASSET_TYPES, type AssetType, searchAssets } from "../../shared/libraryAssets.ts";
import { playerList } from "../../shared/players.ts";
import { type GameDoc, playersCanEditLibrary, playersCanReadLibrary, playersCanSeeQuests, playersCanSeeReputation } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { createAudioLink, createEntry, type Entries, moveEntry, type PlayerName, uploadLibraryFile, useGmLibrary, usePlayerLibrary } from "../components/library/LibraryParts.tsx";
import { AssetPreview, useAssetRows } from "../components/library/AssetParts.tsx";
import {
  AssetIcon,
  AssetRows,
  EntryCard,
  EntryDrawer,
  EntryGrid,
  EntryRows,
  LibraryRail,
  NewMenu,
  type NewKind,
  placeLabel,
  useListView,
  useNarrow,
  ViewSwitch,
} from "../components/library/Browse.tsx";
import { PeopleBoard } from "../components/library/PeopleParts.tsx";
import { createQuest, QuestEditor, QuestList, QuestLog, useGmQuests, usePlayerQuests } from "../components/quests/QuestParts.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell } from "../components/shell/GameShell.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { forgetLibrary, LibrarySwitcher, rememberLibrary } from "../components/library/LibrarySwitcher.tsx";
import { FindButton, useProvideQuickFind } from "../components/library/quickFindShell.tsx";
import { friendlyError } from "../firebase.ts";
import { PageLoader, InlineLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { usePins, togglePin } from "../libraryPins.ts";
import { usePrefs } from "../prefs.ts";

/**
 * The Campaign library (shared/library.ts, design/library-redesign in the project files). The GM
 * files documents, images, PDFs and audio in folders and tags, and chooses who can read each one;
 * players read what's shared with them, when the GM lets them (Game settings). Two layouts, picked in
 * each person's Settings: Shelves (a rail, a list and a reading drawer) or the Card catalog (shelves
 * of cards). Quick find (Ctrl K) searches it from any page of the game.
 */
export function Library() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const member = !!user && !!game.data?.memberIds?.includes(user.id);
  // The top bar's Library comes back here next time (shared/libraryHub.ts); a game you left doesn't.
  useEffect(() => {
    if (game.loading) return;
    if (member) rememberLibrary(id);
    else forgetLibrary();
  }, [id, member, game.loading]);

  if (game.loading) return <PageLoader />;
  if (game.error || !game.data || !user || !member) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only people in this game can open its library.</p>
          <Link to="/library?pick">Open another library</Link>
        </main>
      </>
    );
  }
  return isGm ? <GmLibrary gameId={id} game={game.data} /> : <PlayerLibrary gameId={id} game={game.data} uid={user.id} />;
}

/** Everyone in the game by uid, for "Added by …": their display names. */
function memberNames(game: GameDoc): Record<string, string> {
  return Object.fromEntries(Object.entries(game.members ?? {}).map(([uid, m]) => [uid, m.displayName]));
}

// ---- Where the page is, in its address ----

interface Nav {
  place: LibraryPlace;
  /** Whether the address names a place (on a phone, no place means the library's home). */
  placed: boolean;
  entry?: string;
  editing: boolean;
  asset?: string;
  go: (next: { place?: LibraryPlace; entry?: string | null; edit?: boolean; asset?: string | null; quest?: string }) => void;
  /** Back to the library's front: the rail on a phone, the shelves in the Card catalog. */
  home: () => void;
}

/**
 * The page's place, open entry and open asset, kept in the address (?in=…&entry=…&edit=1&asset=…)
 * so Back works and links open the same view. An entry opened with no place shows in its folder.
 */
function useLibraryNav(entries: Entries | undefined): Nav {
  const [params, setParams] = useSearchParams();
  const entry = params.get("entry") ?? undefined;
  const placed = params.has("in") || params.has("section");
  let place = placeOf(params.get("in"), params.get("section"));
  if (!placed && entry && entries?.[entry]) {
    const folder = parentOf(entries, entries[entry]);
    if (folder) place = { at: "folder", id: folder };
  }
  return {
    place,
    placed,
    entry,
    editing: params.get("edit") === "1",
    asset: params.get("asset") ?? undefined,
    go: (next) => {
      const p = new URLSearchParams();
      const nextPlace = next.place ?? place;
      const moved = !!next.place && placeKey(next.place) !== placeKey(place);
      if (next.place || placed) p.set("in", placeKey(nextPlace));
      const e = next.entry === undefined ? (moved ? undefined : entry) : next.entry ?? undefined;
      if (e) p.set("entry", e);
      if (e && next.edit) p.set("edit", "1");
      const a = next.asset === undefined ? (moved ? undefined : params.get("asset")) : next.asset;
      if (a) p.set("asset", a);
      const quest = next.quest ?? params.get("quest");
      if (quest && nextPlace.at === "quests") p.set("quest", quest);
      setParams(p, { replace: !next.place });
    },
    home: () => setParams({}),
  };
}

// ---- The page ----

function Header({ gameId, game, actions, sub }: { gameId: string; game: GameDoc; actions?: ReactNode; sub?: ReactNode }) {
  const { user } = useAuth();
  return (
    <header className="lib-head">
      <div className="lib-head-row">
        <h1>{PLACE_NAMES.library}</h1>
        {user && <LibrarySwitcher uid={user.id} gameId={gameId} gameName={game.name} />}
        <span className="grow" />
        <FindButton />
        {actions}
      </div>
      {sub}
    </header>
  );
}

/** The filters every list shares: Kind, who can read it, a tag, words; and the sort. */
interface Filters {
  query: string;
  kind: LibraryKind | "";
  shared: SharedFilter;
  tag: string;
  sort: LibrarySort;
}
const NO_FILTERS: Filters = { query: "", kind: "", shared: "", tag: "", sort: "name" };

function FilterBar({ f, setF, gm, entries, sort = true, kinds, compact }: { f: Filters; setF: (f: Filters) => void; gm: boolean; entries: Entries; sort?: boolean; kinds?: LibraryKind[]; compact?: boolean }) {
  const search = <input type="search" className="lib-filter" placeholder="Filter" aria-label="Filter this list" value={f.query} onChange={(e) => setF({ ...f, query: e.target.value })} />;
  const set = (f.kind ? 1 : 0) + (f.shared ? 1 : 0) + (f.tag ? 1 : 0);
  // Phones fold the menus away, so the list starts near the top.
  if (compact)
    return (
      <>
        {search}
        <details className="lib-filters-more">
          <summary>Filters and sort{set ? ` (${set})` : ""}</summary>
          <div className="lib-toolbar">
            <FilterMenus f={f} setF={setF} gm={gm} entries={entries} sort={sort} kinds={kinds} />
          </div>
        </details>
      </>
    );
  return (
    <>
      {search}
      <FilterMenus f={f} setF={setF} gm={gm} entries={entries} sort={sort} kinds={kinds} />
    </>
  );
}

function FilterMenus({ f, setF, gm, entries, sort = true, kinds }: { f: Filters; setF: (f: Filters) => void; gm: boolean; entries: Entries; sort?: boolean; kinds?: LibraryKind[] }) {
  const tags = useMemo(() => allTags(entries), [entries]);
  return (
    <>
      <select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as LibraryKind | "" })}>
        <option value="">Any kind</option>
        {LIBRARY_KINDS.filter((k) => !kinds || kinds.includes(k.key)).map((k) => (
          <option key={k.key} value={k.key}>
            {k.plural}
          </option>
        ))}
      </select>
      {gm && (
        <select aria-label="Who can read it" value={f.shared} onChange={(e) => setF({ ...f, shared: e.target.value as SharedFilter })}>
          <option value="">Shared with anyone</option>
          <option value="gm">Only me</option>
          <option value="all">Everyone</option>
          <option value="some">Some players</option>
        </select>
      )}
      {tags.length > 0 && (
        <select aria-label="Tag" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })}>
          <option value="">Any tag</option>
          {tags.map((t) => (
            <option key={t.tag} value={t.tag}>
              #{t.tag}
            </option>
          ))}
        </select>
      )}
      {sort && (
        <select aria-label="Sort" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value as LibrarySort })}>
          <option value="name">By name</option>
          <option value="edited">Recently edited</option>
          <option value="kind">By kind</option>
        </select>
      )}
    </>
  );
}

function GmLibrary({ gameId, game }: { gameId: string; game: GameDoc }) {
  const entries = useGmLibrary(gameId);
  useProvideQuickFind(gameId, entries);
  const characters = useCollection<Character>(`games/${gameId}/characters`);
  const nav = useLibraryNav(entries);
  const pins = usePins(gameId);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  /** The "Audio link" form, while it's open. */
  const [audioForm, setAudioForm] = useState<{ url: string; name: string } | null>(null);
  const players: PlayerName[] = useMemo(
    () => playerList(gameId, game, characters, true).map((p) => ({ uid: p.uid, name: p.character?.name || p.username })),
    [gameId, game, characters],
  );
  const names = useMemo(() => Object.fromEntries(players.map((p) => [p.uid, p.name])), [players]);

  if (!entries) return <PageLoader />;

  const entry = nav.entry ? entries[nav.entry] : undefined;
  // New things go in the folder that's open, or the folder of the entry that's open.
  const here = nav.place.at === "folder" && entries[nav.place.id] ? nav.place.id : entry ? (entry.kind === "folder" ? nav.entry! : parentOf(entries, entry)) : "";
  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    setError("");
    try {
      await job();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy("");
    }
  };
  const add = (k: NewKind) => {
    if (k === "audio") return setAudioForm(audioForm ? null : { url: "", name: "" });
    if (k === "quest")
      return run("Adding a quest…", async () => {
        nav.go({ place: { at: "quests" }, quest: await createQuest(gameId) });
      });
    return run(`Adding ${k === "doc" ? "a document" : k === "table" ? "a random table" : k === "encounter" ? "an encounter" : `a ${k}`}…`, async () => {
      const newId = await createEntry(gameId, k, { parent: here, now: Date.now() });
      nav.go({ entry: newId, edit: k !== "folder" });
    });
  };
  const upload = (files: FileList | null) =>
    run("Uploading…", async () => {
      let last = "";
      for (const file of Array.from(files ?? [])) {
        const up = await uploadLibraryFile(gameId, file);
        last = await createEntry(gameId, up.kind!, { ...up, name: file.name.replace(/\.[^.]+$/, ""), parent: here, now: Date.now() });
      }
      if (last) nav.go({ entry: last });
    });
  const addAudioLink = (url: string, name: string) =>
    run("Saving the link…", async () => {
      const id = await createAudioLink(gameId, url, { name, parent: here });
      setAudioForm(null);
      nav.go({ entry: id });
    });
  const extraActions =
    entry?.recap && discordOn(game, "recap") ? (
      // Session recaps (shared/discord.ts): the GM posts a finished one to the game's Discord channel.
      <ConfirmButton className="small" confirmLabel="Post it?" confirmHint="Everyone in your Discord channel can read it." ms={4000} onConfirm={() => void postToDiscord(gameId, game, { event: "recap", title: entry.name, body: entry.body ?? "" }, { confirm: true })}>
        Post to Discord
      </ConfirmButton>
    ) : undefined;

  const actions = (
    <>
      <label className={"button-like lib-upload" + (busy ? " disabled" : "")} title="Upload images or PDFs">
        <Upload aria-hidden="true" />
        <span className="lib-upload-label">Upload</span>
        <input
          type="file"
          multiple
          hidden
          disabled={!!busy}
          accept="image/png,image/jpeg,image/gif,image/webp,application/pdf"
          onChange={(e) => {
            const f = e.target.files;
            void upload(f).finally(() => (e.target.value = ""));
          }}
        />
      </label>
      <NewMenu onPick={(k) => void add(k)} disabled={!!busy} where={here ? entries[here]?.name : undefined} />
    </>
  );
  const sub = (
    <>
      {!playersCanReadLibrary(game) && (
        <p className="muted small lib-head-note">
          Everything here is yours alone until you share it. Players can't open the library yet: turn it on in <Link to={`/games/${gameId}/settings`}>Game settings</Link>, or show an entry to them from the
          Library menu while you run the game.
        </p>
      )}
      {audioForm && (
        <form
          className="lib-audio-form panel"
          onSubmit={(e) => {
            e.preventDefault();
            void addAudioLink(audioForm.url, audioForm.name);
          }}
        >
          <input type="url" required aria-label="Audio link" placeholder="https://… (YouTube, SoundCloud or an audio file)" value={audioForm.url} onChange={(e) => setAudioForm({ ...audioForm, url: e.target.value })} disabled={!!busy} />
          <input aria-label="Name" placeholder="Name (optional)" maxLength={80} value={audioForm.name} onChange={(e) => setAudioForm({ ...audioForm, name: e.target.value })} disabled={!!busy} />
          <div className="row">
            <button type="submit" disabled={!!busy || !audioForm.url.trim()}>
              Save link
            </button>
            <button type="button" className="link" onClick={() => setAudioForm(null)}>
              Cancel
            </button>
          </div>
          <p className="muted small">Music and sounds are added by link, so they cost the game nothing to play. Linked audio shows up in the Sound menu.</p>
        </form>
      )}
      {(busy || error) && (
        <p className={error ? "error small" : "muted small"} role="status">
          {error || busy}
        </p>
      )}
    </>
  );
  const starter =
    Object.keys(entries).length === 0 ? (
      <div className="lib-empty">
        <p className="muted">Your library is empty. Use New to write your first document, or start with some folders.</p>
        <button
          type="button"
          disabled={!!busy}
          onClick={() =>
            run("Adding folders…", async () => {
              for (const name of STARTER_FOLDERS) await createEntry(gameId, "folder", { name, now: Date.now() });
            })
          }
        >
          Start with folders for {STARTER_FOLDERS.join(", ")}
        </button>
      </div>
    ) : null;

  return (
    <LibraryShell
      gameId={gameId}
      game={game}
      entries={entries}
      nav={nav}
      pins={pins}
      gm
      players={players}
      names={names}
      nameOf={{ ...memberNames(game), ...names }}
      header={<Header gameId={gameId} game={game} actions={actions} sub={sub} />}
      fab={<NewMenu fab onPick={(k) => void add(k)} disabled={!!busy} where={here ? entries[here]?.name : undefined} />}
      onMove={(entryId, folderId) => void run("Moving…", () => moveEntry(gameId, entries, entryId, folderId))}
      extraActions={extraActions}
      empty={starter}
      quests={<QuestStudio gameId={gameId} entries={entries} players={players} />}
    />
  );
}

interface ShellProps {
  gameId: string;
  game: GameDoc;
  entries: Entries;
  nav: Nav;
  pins: string[];
  gm: boolean;
  /** A player who may add and edit shared party notes: their uid. */
  partyEditor?: string;
  players: PlayerName[];
  names: Record<string, string>;
  nameOf: Record<string, string>;
  header: ReactNode;
  fab?: ReactNode;
  onMove?: (id: string, folderId: string) => void;
  extraActions?: ReactNode;
  /** Shown instead of an empty list (the GM's starter folders, a player's "nothing shared yet"). */
  empty?: ReactNode;
  quests?: ReactNode;
  showRep?: boolean;
  questsOn?: boolean;
}

/** The two layouts, Shelves and the Card catalog, around the same parts. */
function LibraryShell(p: ShellProps) {
  const { entries, nav, gm } = p;
  const { libraryCards } = usePrefs();
  const narrow = useNarrow();
  const [view, setView] = useListView();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const entry = nav.entry ? p.entries[nav.entry] : undefined;
  const links = useMemo(() => inboundCounts(entries), [entries]);
  const place = nav.place;
  const assetType = place.at === "asset" ? place.type : undefined;
  const assetRows = useAssetRows(p.gameId, gm ? assetType : undefined);
  // Filters belong to the list they were set on.
  const key = placeKey(place);
  useEffect(() => setF((old) => ({ ...NO_FILTERS, sort: old.sort })), [key]);

  const open = (id: string) => nav.go({ entry: id, edit: false, asset: null });
  const onPlace = (pl: LibraryPlace) => nav.go({ place: pl, entry: null, asset: null });
  const drawer = entry && nav.entry && (
    <EntryDrawer
      gameId={p.gameId}
      id={nav.entry}
      entry={entry}
      entries={entries}
      gm={gm}
      editor={p.partyEditor && partyCanEdit(entry) ? p.partyEditor : undefined}
      players={p.players}
      nameOf={p.nameOf}
      editing={nav.editing && (gm || (!!p.partyEditor && partyCanEdit(entry)))}
      setEditing={(on) => nav.go({ entry: nav.entry!, edit: on })}
      onOpen={open}
      onPlace={onPlace}
      onClose={() => nav.go({ entry: null })}
      onDeleted={() => nav.go({ entry: null })}
      pinned={p.pins.includes(nav.entry)}
      onPin={() => togglePin(p.gameId, nav.entry!)}
      showRep={p.showRep}
      extraActions={p.extraActions}
    />
  );
  const asset = assetRows?.find((r) => r.id === nav.asset);
  const assetDrawer = asset && (
    <div className="lib-drawer-body">
      <div className="lib-drawer-top">
        <AssetIcon type={asset.type} />
        <span className="muted small">{ASSET_TYPES.find((t) => t.key === asset.type)?.label}</span>
        <span className="grow" />
        <button type="button" className="lib-icon-btn" aria-label="Close" title="Close" onClick={() => nav.go({ asset: null })}>
          ✕
        </button>
      </div>
      <AssetPreview row={asset} />
    </div>
  );

  // What the main column shows for each place.
  const list = place.at === "quests" || place.at === "board" || place.at === "asset" ? [] : entriesAt(entries, place, f, f.sort, p.pins);
  const filtering = !!(f.query || f.kind || f.shared || f.tag);
  const listBody = (cardsOnly: boolean) => {
    if (place.at === "quests") return p.quests;
    if (place.at === "board") return <PeopleBoard gameId={p.gameId} entries={entries} gm={gm} onOpen={open} showRep={p.showRep} />;
    if (place.at === "asset") {
      const rows = assetRows ? searchAssets(assetRows, f.query) : undefined;
      return (
        <>
          <div className="lib-toolbar">
            <Crumbs place={place} entries={entries} onPlace={onPlace} />
            <span className="grow" />
            <input type="search" className="lib-filter" placeholder="Filter" aria-label="Filter this list" value={f.query} onChange={(e) => setF({ ...f, query: e.target.value })} />
            {!cardsOnly && <ViewSwitch view={view} onView={setView} />}
          </div>
          {!rows ? (
            <InlineLoader />
          ) : rows.length ? (
            <AssetRows rows={rows} selected={nav.asset} onSelect={(id) => nav.go({ asset: id, entry: null })} view={cardsOnly ? "grid" : view} />
          ) : (
            <p className="muted small lib-none">{assetRows?.length ? "Nothing matches." : "None yet."}</p>
          )}
          {rows && (
            <p className="muted small lib-count">
              {assetRows!.length} {ASSET_TYPES.find((t) => t.key === assetType)!.plural.toLowerCase()} · opens in its own editor
            </p>
          )}
        </>
      );
    }
    return (
      <>
        <div className="lib-toolbar">
          <Crumbs place={place} entries={entries} onPlace={onPlace} />
          <span className="grow" />
          <FilterBar f={f} setF={setF} gm={gm} entries={entries} compact={narrow} kinds={place.at === "shelf" ? CAMPAIGN_SHELVES.find((s) => s.key === place.shelf)!.kinds : undefined} />
          {!cardsOnly && <ViewSwitch view={view} onView={setView} />}
        </div>
        {list.length ? (
          cardsOnly || view === "grid" ? (
            <EntryGrid list={list} entries={entries} selected={nav.entry} onSelect={open} names={p.names} pins={p.pins} />
          ) : (
            <EntryRows list={list} entries={entries} selected={nav.entry} onSelect={open} names={gm ? p.names : undefined} links={links} draggable={!!p.onMove} showPath={place.at !== "folder"} pins={p.pins} />
          )
        ) : Object.keys(entries).length === 0 && p.empty ? (
          p.empty
        ) : (
          <p className="muted small lib-none">{filtering ? "Nothing matches." : place.at === "folder" ? "This folder is empty. New puts things here." : place.at === "pinned" ? "Pin an entry from its drawer to keep it here." : "Nothing here yet."}</p>
        )}
        <p className="muted small lib-count">
          {list.length} {list.length === 1 ? "entry" : "entries"} here · {shelfCounts(entries).all} in the library
          {gm && place.at === "folder" && !narrow && " · drag rows onto a folder on the left to file them"}
        </p>
      </>
    );
  };
  const wide = place.at === "quests" || place.at === "board";
  const rail = <LibraryRail entries={entries} place={place} onPlace={onPlace} pins={p.pins} onOpen={open} gm={gm} questsOn={p.questsOn} onMove={p.onMove} />;
  const sheet = drawer || assetDrawer;

  // Phones: the rail is the home screen; a place is one list; an entry opens as a sheet.
  if (narrow) {
    const home = !nav.placed;
    return (
      <>
        <GameShell gameId={p.gameId} iconRail>
        <main className="lib-page lib-phone">
          {p.header}
          {home ? (
            <section className="lib-phone-home">
              {libraryCards ? <CatalogHome {...p} onOpen={open} onPlace={onPlace} compact /> : rail}
            </section>
          ) : (
            <section className="lib-phone-list">
              <button type="button" className="link lib-phone-back" onClick={nav.home}>
                <ChevronLeft aria-hidden="true" /> Library
              </button>
              {listBody(libraryCards)}
            </section>
          )}
          {sheet && (
            <div className="lib-sheet-scrim" onMouseDown={(e) => e.target === e.currentTarget && nav.go({ entry: null, asset: null })}>
              <aside className="lib-sheet panel" aria-label="Open entry">
                {sheet}
              </aside>
            </div>
          )}
          {p.fab}
        </main>
      </GameShell>
      </>
    );
  }

  // The Card catalog: shelves of cards; a place is one grid; an entry opens in a side sheet.
  if (libraryCards) {
    const home = !nav.placed;
    return (
      <>
        <GameShell gameId={p.gameId} iconRail>
        <main className="lib-page lib-catalog">
          {p.header}
          {home ? <CatalogHome {...p} onOpen={open} onPlace={onPlace} /> : <section className={"lib-catalog-place" + (wide ? " wide" : "")}>{listBody(true)}</section>}
          {sheet && (
            <div className="lib-sheet-scrim side" onMouseDown={(e) => e.target === e.currentTarget && nav.go({ entry: null, asset: null })}>
              <aside className={"lib-side-sheet panel" + (nav.editing ? " editing" : "")} aria-label="Open entry">
                {sheet}
              </aside>
            </div>
          )}
        </main>
      </GameShell>
      </>
    );
  }

  // Shelves: the rail, the list, and the reading drawer.
  return (
    <>
      <GameShell gameId={p.gameId} iconRail>
      <main className="lib-page lib-shelves-page">
        {p.header}
        <div className={"lib-shelves" + (wide ? " wide" : "") + (nav.editing && entry ? " editing" : "")}>
          <aside className="lib-rail-col panel">{rail}</aside>
          <section className="lib-main-col panel">{listBody(false)}</section>
          {!wide && (
            <aside className="lib-drawer panel" aria-label="Open entry">
              {sheet || (
                <div className="lib-welcome muted">
                  <p>Pick an entry to read it here.</p>
                  <p className="small">
                    Edit to change it. Documents use simple formatting: <code># Heading</code>, <code>**bold**</code>, <code>*italics*</code>, <code>- lists</code>, and <code>[[Entry name]]</code> to link to another entry.
                    {gm && " Tags group entries across folders, and pins keep your favourites at the top of the rail on this device."}
                  </p>
                </div>
              )}
            </aside>
          )}
        </div>
      </main>
      </GameShell>
    </>
  );
}

function Crumbs({ place, entries, onPlace }: { place: LibraryPlace; entries: Entries; onPlace: (p: LibraryPlace) => void }) {
  if (place.at !== "folder") return <h2 className="lib-place-title">{placeLabel(place, entries)}</h2>;
  const path: { id: string; name: string }[] = [];
  let at: string | undefined = place.id;
  for (let i = 0; at && entries[at] && i < 10; i++) {
    path.unshift({ id: at, name: entries[at].name });
    at = parentOf(entries, entries[at]) || undefined;
  }
  return (
    <nav className="lib-crumbs" aria-label="Folder">
      {path.map((f, i) => (
        <span key={f.id}>
          {i > 0 && <span className="muted"> / </span>}
          {i === path.length - 1 ? (
            <h2 className="lib-place-title">{f.name}</h2>
          ) : (
            <button type="button" className="link" onClick={() => onPlace({ at: "folder", id: f.id })}>
              {f.name}
            </button>
          )}
        </span>
      ))}
    </nav>
  );
}

/** The Card catalog's front: shelves you scan at a glance, each with See all. */
function CatalogHome(p: ShellProps & { onOpen: (id: string) => void; onPlace: (pl: LibraryPlace) => void; compact?: boolean }) {
  const { entries, gm } = p;
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const tags = useMemo(() => allTags(entries), [entries]);
  const f = { query, tag };
  const pinned = p.pins.filter((id) => entries[id] && entries[id].kind !== "folder").map((id) => [id, entries[id]] as [string, LibraryEntry]);
  const recent = recentEntries(entries, 10).filter(([id]) => !p.pins.includes(id));
  const top = query || tag ? [] : [...pinned, ...recent].slice(0, 10);
  const shelf = (label: string, place: LibraryPlace, list: [string, LibraryEntry][], icon?: ReactNode) =>
    list.length > 0 && (
      <section className="lib-shelf" key={label}>
        <div className="lib-shelf-head">
          {icon}
          <h2>{label}</h2>
          <span className="lib-count-n">{list.length}</span>
          <span className="lib-shelf-rule" />
          <button type="button" className="link small" onClick={() => p.onPlace(place)}>
            See all ›
          </button>
        </div>
        <div className="lib-shelf-row">
          {list.slice(0, 12).map(([id, e]) => (
            <EntryCard key={id} id={id} entry={e} entries={entries} on={p.nav.entry === id} onSelect={p.onOpen} names={p.names} pinned={p.pins.includes(id)} compact={p.compact} />
          ))}
        </div>
      </section>
    );
  const at = (shelf: "people" | "media" | "docs" | "tables") => entriesAt(entries, { at: "shelf", shelf }, f, "edited");
  const folders = Object.entries(entries).filter(([, e]) => e.kind === "folder" && !parentOf(entries, e));
  const nothing = Object.keys(entries).length === 0;
  return (
    <div className="lib-catalog-home">
      <div className="lib-catalog-bar">
        <input type="search" className="lib-filter big" placeholder="Narrow every shelf: names and text" aria-label="Narrow every shelf" value={query} onChange={(e) => setQuery(e.target.value)} />
        {tags.length > 0 && (
          <div className="row wrap lib-catalog-tags">
            {tags.slice(0, 12).map((t) => (
              <button key={t.tag} type="button" className={"lib-tag" + (tag === t.tag ? " on" : "")} aria-pressed={tag === t.tag} onClick={() => setTag(tag === t.tag ? "" : t.tag)}>
                #{t.tag}
              </button>
            ))}
          </div>
        )}
      </div>
      {nothing && (p.empty ?? <p className="muted">Nothing here yet.</p>)}
      {top.length > 0 && shelf(pinned.length ? "Pinned & recent" : "Recently edited", { at: "pinned" }, top)}
      {shelf("People & factions", { at: "shelf", shelf: "people" }, at("people"))}
      {shelf("Handouts & media", { at: "shelf", shelf: "media" }, at("media"))}
      {shelf("Documents", { at: "shelf", shelf: "docs" }, at("docs"))}
      {shelf("Tables & encounters", { at: "shelf", shelf: "tables" }, at("tables"))}
      {(query || tag) && !["people", "media", "docs", "tables"].some((s) => at(s as "docs").length) && <p className="muted">Nothing on any shelf matches.</p>}
      {!query && !tag && (
        <section className="lib-shelf">
          <div className="lib-shelf-head">
            <h2>More</h2>
            <span className="lib-shelf-rule" />
          </div>
          <div className="lib-tiles">
            {(gm || p.questsOn) && (
              <button type="button" className="lib-tile" onClick={() => p.onPlace({ at: "quests" })}>
                Quests
              </button>
            )}
            {at("people").length > 0 && (
              <button type="button" className="lib-tile" onClick={() => p.onPlace({ at: "board" })}>
                Relationship board
              </button>
            )}
            {p.pins.length > 0 && (
              <button type="button" className="lib-tile" onClick={() => p.onPlace({ at: "pinned" })}>
                Pinned
              </button>
            )}
            <button type="button" className="lib-tile" onClick={() => p.onPlace({ at: "shelf", shelf: "all" })}>
              Everything
            </button>
            {folders.map(([id, e]) => (
              <button key={id} type="button" className="lib-tile" onClick={() => p.onPlace({ at: "folder", id })}>
                <span className="kind-icon kind-folder" aria-hidden="true">
                  ▸
                </span>{" "}
                {e.name}
              </button>
            ))}
          </div>
          {gm && (
            <>
              <h3 className="lib-rail-head">Game assets</h3>
              <div className="lib-tiles">
                {ASSET_TYPES.map((t) => (
                  <button key={t.key} type="button" className="lib-tile" onClick={() => p.onPlace({ at: "asset", type: t.key as AssetType })}>
                    <AssetIcon type={t.key} /> {t.plural}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** The GM's quests: a list on the left, the quest being written on the right. */
function QuestStudio({ gameId, entries, players }: { gameId: string; entries: Entries; players: PlayerName[] }) {
  const quests = useGmQuests(gameId);
  const [params, setParams] = useSearchParams();
  const picked = params.get("quest") ?? undefined;
  const pick = (id?: string) => setParams(id ? { in: "quests", quest: id } : { in: "quests" }, { replace: true });
  const [error, setError] = useState("");
  const quest = picked ? quests?.[picked] : undefined;
  return (
    <div className="lib-studio">
      <aside className="lib-side">
        <div className="row wrap lib-actions">
          <button
            type="button"
            onClick={async () => {
              try {
                pick(await createQuest(gameId));
              } catch (err) {
                setError(friendlyError(err));
              }
            }}
          >
            + Quest
          </button>
        </div>
        {error && <p className="error small">{error}</p>}
        {quests ? <QuestList quests={quests} selected={picked} onSelect={pick} /> : <InlineLoader />}
      </aside>
      <section className="lib-main">
        {quest && picked ? (
          <QuestEditor key={picked} gameId={gameId} id={picked} saved={quest} entries={entries} players={players} onDeleted={() => pick(undefined)} onOpenEntry={(i) => setParams({ entry: i }, { replace: true })} />
        ) : (
          <div className="lib-welcome muted">
            <p>Pick a quest on the left, or start a new one.</p>
            <p className="small">Objectives can be hidden from players, clues stay hidden until you reveal them, and a reward pays out once from the Quests menu on the GM screen.</p>
          </div>
        )}
      </section>
    </div>
  );
}

/** A player's Library: what the GM shared with everyone or with them, in the same two layouts. */
function PlayerLibrary({ gameId, game, uid }: { gameId: string; game: GameDoc; uid: string }) {
  const on = playersCanReadLibrary(game);
  const { entries, error } = usePlayerLibrary(gameId, uid, on);
  useProvideQuickFind(gameId, entries);
  const nav = useLibraryNav(entries);
  const pins = usePins(gameId);
  const questsOn = playersCanSeeQuests(game);
  const playerQuests = usePlayerQuests(gameId, uid, questsOn);
  const showRep = playersCanSeeReputation(game);
  const canEdit = playersCanEditLibrary(game);
  const [busy, setBusy] = useState("");
  const add = async (k: NewKind) => {
    if (k !== "doc" && k !== "person" && k !== "faction") return;
    setBusy(`Adding a ${k === "doc" ? "note" : k}…`);
    try {
      const id = await createEntry(gameId, k, { now: Date.now(), visibility: "all", ...(k === "doc" ? { name: "Untitled note" } : {}) });
      nav.go({ entry: id, edit: true });
      setBusy("");
    } catch (err) {
      setBusy(friendlyError(err));
    }
  };
  const actions = canEdit && on && <NewMenu kinds={["doc", "person", "faction"]} onPick={(k) => void add(k)} disabled={!!busy && !busy.startsWith("Couldn")} />;
  const sub = (
    <>
      <p className="muted small lib-head-note">
        {canEdit
          ? "The party's shared notes: what your GM shares, and what anyone in the game adds. Everyone can edit notes, people and factions shared with the whole party."
          : "What your GM has shared with the party, or with you."}
      </p>
      {busy && (
        <p className="muted small" role="status">
          {busy}
        </p>
      )}
    </>
  );
  const header = <Header gameId={gameId} game={game} actions={actions} sub={sub} />;
  if (!on || error || !entries) {
    return (
      <>
        <GameShell gameId={gameId} iconRail>
        <main className="lib-page">
          {header}
          {!on ? <p className="muted">Your GM hasn't opened the library to players. Anything they show you arrives as a popup on your phone.</p> : error ? <p className="error">{error}</p> : <InlineLoader />}
        </main>
      </GameShell>
      </>
    );
  }
  return (
    <LibraryShell
      gameId={gameId}
      game={game}
      entries={entries}
      nav={nav}
      pins={pins}
      gm={false}
      partyEditor={canEdit ? uid : undefined}
      players={[]}
      names={{}}
      nameOf={memberNames(game)}
      header={header}
      fab={canEdit ? <NewMenu fab kinds={["doc", "person", "faction"]} onPick={(k) => void add(k)} /> : undefined}
      empty={<p className="muted">{canEdit ? "No notes yet. Use New to add the first one." : "Nothing has been shared with you yet."}</p>}
      showRep={showRep}
      questsOn={questsOn}
      quests={
        playerQuests.error ? (
          <p className="error">{playerQuests.error}</p>
        ) : playerQuests.quests ? (
          <QuestLog quests={playerQuests.quests} entries={entries} onOpenEntry={(i) => nav.go({ entry: i })} />
        ) : (
          <InlineLoader />
        )
      }
    />
  );
}
