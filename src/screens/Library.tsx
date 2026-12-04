import { discordOn } from "../../shared/discord.ts";
import { postToDiscord } from "../discord.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { ArrowLeft, BookOpen, Landmark, Library as LibraryIcon, ScrollText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { Character } from "../../shared/character.ts";
import { backlinks, folderPath, LIBRARY_KINDS, type LibraryKind, PARTY_KINDS, parentOf, partyCanEdit, searchLibrary, STARTER_FOLDERS } from "../../shared/library.ts";
import { ASSET_TYPES, type AssetType } from "../../shared/libraryAssets.ts";
import { playerList } from "../../shared/players.ts";
import { type GameDoc, playersCanEditLibrary, playersCanReadLibrary, playersCanSeeQuests, playersCanSeeReputation } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import {
  createEntry,
  type Entries,
  EntryEditor,
  EntryList,
  EntryView,
  KindIcon,
  LibraryTree,
  moveEntry,
  type PlayerName,
  createAudioLink,
  uploadLibraryFile,
  useGmLibrary,
  usePlayerLibrary,
} from "../components/library/LibraryParts.tsx";
import { AssetList, AssetPreview, useAssetRows } from "../components/library/AssetParts.tsx";
import { PeopleBoard } from "../components/library/PeopleParts.tsx";
import { createQuest, QuestEditor, QuestList, QuestLog, useGmQuests, usePlayerQuests } from "../components/quests/QuestParts.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { forgetLibrary, LibrarySwitcher, rememberLibrary } from "../components/library/LibrarySwitcher.tsx";
import { friendlyError } from "../firebase.ts";
import { PageLoader, InlineLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";

/**
 * The Campaign library (shared/library.ts). The GM files documents, images, PDFs and audio in
 * folders and chooses who can read each one; players read what's shared with them, when the GM
 * lets them (Game settings).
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

function Header({ gameId, game, children }: { gameId: string; game: GameDoc; children?: React.ReactNode }) {
  const { user } = useAuth();
  return (
    <header className="sheet-header lib-header">
      <div className="lib-header-nav">
        <Link to={`/games/${gameId}`} className="lib-back">
          <ArrowLeft aria-hidden="true" />
          Back to {game.name || "the game"}
        </Link>
        {user && <LibrarySwitcher uid={user.id} gameId={gameId} gameName={game.name} />}
      </div>
      <h1>Campaign library</h1>
      {children}
    </header>
  );
}

function GmLibrary({ gameId, game }: { gameId: string; game: GameDoc }) {
  const entries = useGmLibrary(gameId);
  const characters = useCollection<Character>(`games/${gameId}/characters`);
  const [params, setParams] = useSearchParams();
  const selected = params.get("entry") ?? undefined;
  const select = (entryId: string | undefined) => setParams(entryId ? { entry: entryId } : {}, { replace: true });
  // Which part of the library is open: its own files, or one kind of the GM's other assets.
  const section = sectionOf(params.get("section"));
  const setSection = (next: LibrarySection) => setParams(next === "files" ? {} : { section: next }, { replace: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<LibraryKind | "">("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  /** The "+ Audio link" form, while it's open. */
  const [audioForm, setAudioForm] = useState<{ url: string; name: string } | null>(null);

  const players: PlayerName[] = useMemo(
    () => playerList(gameId, game, characters, true).map((p) => ({ uid: p.uid, name: p.character?.name || p.username })),
    [gameId, game, characters],
  );
  const names = Object.fromEntries(players.map((p) => [p.uid, p.name]));

  if (!entries) return <PageLoader />;

  const entry = selected ? entries[selected] : undefined;
  // New things go in the folder that's open on the right, or the folder of the entry that's open.
  const here = entry ? (entry.kind === "folder" ? selected! : parentOf(entries, entry)) : "";
  const reveal = (entryId: string, all: Entries = entries) => {
    const next = new Set(open);
    for (const f of folderPath(all, all[entryId]?.kind === "folder" ? entryId : parentOf(all, all[entryId] ?? {}))) next.add(f.id);
    setOpen(next);
    select(entryId);
  };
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
  const add = (k: "folder" | "doc" | "person" | "faction" | "table" | "encounter") =>
    run(`Adding ${k === "doc" ? "a document" : k === "table" ? "a random table" : k === "encounter" ? "an encounter" : `a ${k}`}…`, async () => {
      const newId = await createEntry(gameId, k, { parent: here, now: Date.now() });
      if (here) setOpen(new Set(open).add(here));
      select(newId);
    });
  const upload = (files: FileList | null) =>
    run("Uploading…", async () => {
      let last = "";
      for (const file of Array.from(files ?? [])) {
        const up = await uploadLibraryFile(gameId, file);
        last = await createEntry(gameId, up.kind!, { ...up, name: file.name.replace(/\.[^.]+$/, ""), parent: here, now: Date.now() });
      }
      if (last) {
        if (here) setOpen(new Set(open).add(here));
        select(last);
      }
    });
  const addAudioLink = (url: string, name: string) =>
    run("Saving the link…", async () => {
      const id = await createAudioLink(gameId, url, { name, parent: here });
      setAudioForm(null);
      if (here) setOpen(new Set(open).add(here));
      select(id);
    });
  const results = search.trim() || kind ? searchLibrary(entries, search, kind || undefined) : undefined;
  const count = Object.values(entries).filter((e) => e.kind !== "folder").length;
  const links = selected && entry && entry.kind !== "folder" ? backlinks(entries, selected) : [];

  return (
    <>
      <TopBar />
      <main className="lib-page">
        <Header gameId={gameId} game={game}>
          <p className="muted">
            Lore, places, handouts and notes, in folders. Everything here is yours alone until you share it.{" "}
            {playersCanReadLibrary(game) ? (
              "Players read what you share from their Library."
            ) : (
              <>
                Players can't open the library yet: turn it on in <Link to={`/games/${gameId}/settings`}>Game settings</Link>, or show an entry to them from the
                Library menu while you run the game.
              </>
            )}
          </p>
        </Header>

        <SectionTabs section={section} onPick={setSection} />
        {section === "quests" ? (
          <QuestStudio gameId={gameId} entries={entries} players={players} />
        ) : section === "people" ? (
          <PeopleBoard gameId={gameId} entries={entries} gm onOpen={(i) => reveal(i)} />
        ) : section !== "files" ? (
          <AssetStudio gameId={gameId} type={section} />
        ) : (
        <div className="lib-studio">
          <aside className="lib-side panel">
            <div className="row wrap lib-actions">
              <button type="button" onClick={() => add("doc")} disabled={!!busy}>
                + Document
              </button>
              <button type="button" onClick={() => add("person")} disabled={!!busy}>
                + Person
              </button>
              <button type="button" onClick={() => add("faction")} disabled={!!busy}>
                + Faction
              </button>
              <button type="button" onClick={() => add("table")} disabled={!!busy}>
                + Table
              </button>
              <button type="button" onClick={() => add("encounter")} disabled={!!busy}>
                + Encounter
              </button>
              <button type="button" onClick={() => add("folder")} disabled={!!busy}>
                + Folder
              </button>
              <button type="button" onClick={() => setAudioForm(audioForm ? null : { url: "", name: "" })} disabled={!!busy} aria-expanded={!!audioForm}>
                + Audio link
              </button>
              <label className={"button-like" + (busy ? " disabled" : "")}>
                Upload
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
            </div>
            {audioForm && (
              <form
                className="lib-audio-form"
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
            <input type="search" className="lib-search" placeholder="Search names and text" aria-label="Search the library" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="row wrap lib-kinds">
              <button type="button" className={"chip" + (kind === "" ? " active" : "")} onClick={() => setKind("")}>
                All
              </button>
              {LIBRARY_KINDS.map((k) => (
                <button key={k.key} type="button" className={"chip" + (kind === k.key ? " active" : "")} onClick={() => setKind(kind === k.key ? "" : k.key)}>
                  <KindIcon kind={k.key} /> {k.plural}
                </button>
              ))}
            </div>
            {results ? (
              results.length ? (
                <EntryList list={results} entries={entries} selected={selected} onSelect={(i) => reveal(i)} />
              ) : (
                <p className="muted small">Nothing matches.</p>
              )
            ) : Object.keys(entries).length ? (
              <LibraryTree
                entries={entries}
                selected={selected}
                onSelect={select}
                open={open}
                setOpen={setOpen}
                names={names}
                onMove={(entryId, folderId) => void run("Moving…", () => moveEntry(gameId, entries, entryId, folderId))}
              />
            ) : (
              <div className="lib-empty">
                <p className="muted">Your library is empty.</p>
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
            )}
            <p className="muted small lib-count">
              {count} {count === 1 ? "entry" : "entries"}
            </p>
          </aside>

          <section className="lib-main panel">
            {entry && selected ? (
              <>
                {folderPath(entries, parentOf(entries, entry)).length > 0 && (
                  <nav className="lib-crumbs muted small" aria-label="Folder">
                    {folderPath(entries, parentOf(entries, entry)).map((f, i) => (
                      <span key={f.id}>
                        {i > 0 && " / "}
                        <button type="button" className="link" onClick={() => reveal(f.id)}>
                          {f.name}
                        </button>
                      </span>
                    ))}
                  </nav>
                )}
                <EntryEditor
                  key={selected}
                  gameId={gameId}
                  id={selected}
                  entry={entry}
                  entries={entries}
                  players={players}
                  nameOf={{ ...memberNames(game), ...names }}
                  onOpen={(i) => reveal(i)}
                  onDeleted={() => select(undefined)}
                  extraActions={
                    // Session recaps (shared/discord.ts): the GM posts a finished one to the game's Discord channel.
                    entry.recap && discordOn(game, "recap") ? (
                      <ConfirmButton className="small" confirmLabel="Post it?" confirmHint="Everyone in your Discord channel can read it." ms={4000} onConfirm={() => void postToDiscord(gameId, game, { event: "recap", title: entry.name, body: entry.body ?? "" }, { confirm: true })}>
                        Post to Discord
                      </ConfirmButton>
                    ) : undefined
                  }
                />
                {links.length > 0 && (
                  <aside className="lib-backlinks">
                    <h3 className="small">Linked from</h3>
                    <EntryList list={links} entries={entries} onSelect={(i) => reveal(i)} />
                  </aside>
                )}
              </>
            ) : (
              <div className="lib-welcome muted">
                <p>Pick an entry on the left, or make a new one.</p>
                <p className="small">
                  Documents use simple formatting: <code># Heading</code>, <code>**bold**</code>, <code>*italics*</code>, <code>- lists</code>, and{" "}
                  <code>[[Entry name]]</code> to link to another entry. Drag entries onto a folder to file them.
                </p>
              </div>
            )}
          </section>
        </div>
        )}
      </main>
    </>
  );
}

type LibrarySection = "files" | "people" | "quests" | AssetType;
const sectionOf = (v: string | null): LibrarySection =>
  v === "people" || v === "quests" ? v : ASSET_TYPES.some((t) => t.key === v) ? (v as AssetType) : "files";

/** Library files first, then each kind of asset the GM has made for the game. */
function SectionTabs({ section, onPick }: { section: LibrarySection; onPick: (s: LibrarySection) => void }) {
  return (
    <nav className="row wrap lib-sections" aria-label="Library sections">
      <button type="button" className={"chip" + (section === "files" ? " active" : "")} aria-current={section === "files" ? "page" : undefined} onClick={() => onPick("files")}>
        <BookOpen aria-hidden="true" /> Documents & files
      </button>
      <button type="button" className={"chip" + (section === "people" ? " active" : "")} aria-current={section === "people" ? "page" : undefined} onClick={() => onPick("people")}>
        <Landmark aria-hidden="true" /> People & factions
      </button>
      <button type="button" className={"chip" + (section === "quests" ? " active" : "")} aria-current={section === "quests" ? "page" : undefined} onClick={() => onPick("quests")}>
        <ScrollText aria-hidden="true" /> Quests
      </button>
      {ASSET_TYPES.map((t) => (
        <button key={t.key} type="button" className={"chip" + (section === t.key ? " active" : "")} aria-current={section === t.key ? "page" : undefined} onClick={() => onPick(t.key)}>
          {t.icon} {t.plural}
        </button>
      ))}
    </nav>
  );
}

/** The GM's quests: a list on the left, the quest being written on the right. */
function QuestStudio({ gameId, entries, players }: { gameId: string; entries: Entries; players: PlayerName[] }) {
  const quests = useGmQuests(gameId);
  const [params, setParams] = useSearchParams();
  const picked = params.get("quest") ?? undefined;
  const pick = (id?: string) => setParams(id ? { section: "quests", quest: id } : { section: "quests" }, { replace: true });
  const [error, setError] = useState("");
  const quest = picked ? quests?.[picked] : undefined;
  return (
    <div className="lib-studio">
      <aside className="lib-side panel">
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
      <section className="lib-main panel">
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

/** One kind of the GM's assets: a list on the left, its preview and a link to edit it on the right. */
function AssetStudio({ gameId, type }: { gameId: string; type: AssetType }) {
  const rows = useAssetRows(gameId, type);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string>();
  const row = rows?.find((r) => r.id === picked);
  const label = ASSET_TYPES.find((t) => t.key === type)!;
  return (
    <div className="lib-studio">
      <aside className="lib-side panel">
        <input type="search" className="lib-search" placeholder={`Search ${label.plural.toLowerCase()}`} aria-label={`Search ${label.plural.toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} />
        {rows ? <AssetList rows={rows} search={search} selected={picked} onSelect={setPicked} /> : <InlineLoader />}
        {rows && (
          <p className="muted small lib-count">
            {rows.length} {rows.length === 1 ? label.label.toLowerCase() : label.plural.toLowerCase()}
          </p>
        )}
      </aside>
      <section className="lib-main panel">{row ? <AssetPreview row={row} /> : <p className="muted lib-welcome">Pick one on the left to preview it and open it in its editor.</p>}</section>
    </div>
  );
}

/** A player's read-only Library: what the GM shared with everyone or with them. */
function PlayerLibrary({ gameId, game, uid }: { gameId: string; game: GameDoc; uid: string }) {
  const on = playersCanReadLibrary(game);
  const { entries, error } = usePlayerLibrary(gameId, uid, on);
  const [params, setParams] = useSearchParams();
  const selected = params.get("entry") ?? undefined;
  const select = (entryId: string | undefined) => setParams(entryId ? { entry: entryId } : {}, { replace: true });
  const board = params.get("section") === "people";
  const questTab = params.get("section") === "quests";
  const questsOn = playersCanSeeQuests(game);
  const playerQuests = usePlayerQuests(gameId, uid, questsOn);
  const [search, setSearch] = useState("");
  const showRep = playersCanSeeReputation(game);
  const canEdit = playersCanEditLibrary(game);
  const [busy, setBusy] = useState("");
  const add = async (k: (typeof PARTY_KINDS)[number]) => {
    setBusy(`Adding a ${k === "doc" ? "note" : k}…`);
    try {
      select(await createEntry(gameId, k, { now: Date.now(), visibility: "all", ...(k === "doc" ? { name: "Untitled note" } : {}) }));
      setBusy("");
    } catch (err) {
      setBusy(friendlyError(err));
    }
  };

  const body = !on ? (
    <p className="muted">Your GM hasn't opened the library to players. Anything they show you arrives as a popup on your phone.</p>
  ) : error ? (
    <p className="error">{error}</p>
  ) : !entries ? (
    <InlineLoader />
  ) : !Object.keys(entries).length && !canEdit ? (
    <p className="muted">Nothing has been shared with you yet.</p>
  ) : (
    (() => {
      const list = searchLibrary(entries, search);
      const entry = selected ? entries[selected] : undefined;
      const hasPeople = Object.values(entries).some((e) => e.kind === "person" || e.kind === "faction");
      const tabs = (hasPeople || questsOn) && (
        <nav className="row wrap lib-sections" aria-label="Library sections">
          <button type="button" className={"chip" + (!board && !questTab ? " active" : "")} onClick={() => setParams({}, { replace: true })}>
            <LibraryIcon aria-hidden="true" /> Everything
          </button>
          {hasPeople && (
            <button type="button" className={"chip" + (board ? " active" : "")} onClick={() => setParams({ section: "people" }, { replace: true })}>
              <Landmark aria-hidden="true" /> People & factions
            </button>
          )}
          {questsOn && (
            <button type="button" className={"chip" + (questTab ? " active" : "")} onClick={() => setParams({ section: "quests" }, { replace: true })}>
              <ScrollText aria-hidden="true" /> Quests
            </button>
          )}
        </nav>
      );
      if (questTab && questsOn)
        return (
          <>
            {tabs}
            {playerQuests.error ? (
              <p className="error">{playerQuests.error}</p>
            ) : playerQuests.quests ? (
              <QuestLog quests={playerQuests.quests} entries={entries} onOpenEntry={select} />
            ) : (
              <InlineLoader />
            )}
          </>
        );
      if (board)
        return (
          <>
            {tabs}
            <PeopleBoard gameId={gameId} entries={entries} onOpen={select} showRep={showRep} />
          </>
        );
      return (
        <>
        {tabs}
        <div className="lib-studio">
          <aside className="lib-side panel">
            {canEdit && (
              <>
                <div className="row wrap lib-actions">
                  <button type="button" onClick={() => void add("doc")} disabled={!!busy}>
                    + Note
                  </button>
                  <button type="button" onClick={() => void add("person")} disabled={!!busy}>
                    + Person
                  </button>
                  <button type="button" onClick={() => void add("faction")} disabled={!!busy}>
                    + Faction
                  </button>
                </div>
                {busy && (
                  <p className="muted small" role="status">
                    {busy}
                  </p>
                )}
              </>
            )}
            <input type="search" className="lib-search" placeholder="Search" aria-label="Search the library" value={search} onChange={(e) => setSearch(e.target.value)} />
            {list.length ? (
              <EntryList list={list} entries={entries} selected={selected} onSelect={select} />
            ) : (
              <p className="muted small">{Object.keys(entries).length ? "Nothing matches." : "No notes yet. Add the first one."}</p>
            )}
          </aside>
          <section className="lib-main panel">
            {entry && selected && canEdit && partyCanEdit(entry) ? (
              <EntryEditor
                key={selected}
                gameId={gameId}
                id={selected}
                entry={entry}
                entries={entries}
                players={[]}
                nameOf={memberNames(game)}
                player={uid}
                onOpen={select}
                onDeleted={() => select(undefined)}
              />
            ) : entry ? (
              <article className="lib-editor">
                <h2>
                  <KindIcon kind={entry.kind} /> {entry.name}
                </h2>
                <EntryView entry={entry} entries={entries} onOpen={select} gameId={gameId} id={selected} showRep={showRep} />
              </article>
            ) : (
              <p className="muted">Pick an entry to read it.</p>
            )}
          </section>
        </div>
        </>
      );
    })()
  );

  return (
    <>
      <TopBar />
      <main className="lib-page">
        <Header gameId={gameId} game={game}>
          <p className="muted">
            {canEdit
              ? "The party's shared notes: what your GM shares, and what anyone in the game adds. Everyone can edit notes, people and factions shared with the whole party."
              : "What your GM has shared with the party, or with you."}
          </p>
        </Header>
        {body}
      </main>
    </>
  );
}
