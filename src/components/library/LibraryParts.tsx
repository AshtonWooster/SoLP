import { BookText, ChevronDown, ChevronRight, Dices, FileText, Folder, Image as ImageIcon, Landmark, Music, Swords, User, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { collection, deleteDoc, doc, getDoc, onSnapshot, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";
import { uploadFile } from "../../verify.ts";
import { newId } from "../../../shared/id.ts";
import {
  byFolderThenName,
  childrenOf,
  cleanName,
  cleanSharing,
  fileKind,
  fileProblem,
  editedLabel,
  folderDeleteMoves,
  hasBody,
  partyOwns,
  LIBRARY_BODY_MAX,
  LIBRARY_KINDS,
  LIBRARY_NAME_MAX,
  type LibraryEntry,
  type LibraryKind,
  type LibraryVisibility,
  moveProblem,
  newEntry,
  parentOf,
  sharingLabel,
} from "../../../shared/library.ts";
import { useCollection } from "../../api.ts";
import { auth, db, friendlyError, storage } from "../../firebase.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { IMAGE_CACHE_CONTROL, uploadImage } from "../ImageUpload.tsx";
import { Markdown } from "./Markdown.tsx";
import { formatDateTime } from "../../../shared/clocks.ts";
import { audioLink, linkKind, linkSite } from "../../../shared/sound.ts";
import type { TableState } from "../../../shared/types.ts";
import { FactionPanel, PartyCardEditor, PeopleCard, PersonPanel } from "./PeopleParts.tsx";
import { RollTableEditor, RollTableView } from "./RollTableParts.tsx";
import { EncounterEditor, EncounterView } from "./EncounterParts.tsx";
import { TagsField } from "./TagsField.tsx";

export type Entries = Record<string, LibraryEntry>;
export interface PlayerName {
  uid: string;
  name: string;
}

const libDoc = (gameId: string, id: string) => doc(db, "games", gameId, "library", id);

/** The whole library, for the GM. */
export function useGmLibrary(gameId: string | null): Entries | undefined {
  return useCollection<LibraryEntry>(gameId ? `games/${gameId}/library` : null);
}

/**
 * What a player can read: entries shared with everyone, and entries shared with them by name. Two
 * queries, because the security rules only let a player ask for those (firestore.rules).
 * Undefined while loading; an error once either is refused (the Game setting is off).
 */
export function usePlayerLibrary(gameId: string, uid: string | undefined, on: boolean): { entries?: Entries; error?: string } {
  const [all, setAll] = useState<Entries>();
  const [mine, setMine] = useState<Entries>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    setAll(undefined);
    setMine(undefined);
    setError(undefined);
    if (!gameId || !uid || !on) return;
    const col = collection(db, "games", gameId, "library");
    const listen = (q: ReturnType<typeof query>, set: (e: Entries) => void) =>
      onSnapshot(
        q,
        (snap) => set(Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as LibraryEntry]))),
        (err) => setError(friendlyError(err)),
      );
    const a = listen(query(col, where("visibility", "==", "all")), setAll);
    const b = listen(query(col, where("sharedWith", "array-contains", uid)), setMine);
    return () => (a(), b());
  }, [gameId, uid, on]);
  return { entries: all && mine ? { ...all, ...mine } : undefined, error };
}

export async function createEntry(gameId: string, kind: LibraryKind, a: Parameters<typeof newEntry>[1]): Promise<string> {
  const id = newId();
  await setDoc(libDoc(gameId, id), newEntry(kind, { by: auth.currentUser?.uid, ...a }));
  return id;
}

/** Saves a change, signed by whoever made it, so the party can see who edited what. */
export async function updateEntry(gameId: string, id: string, patch: Partial<LibraryEntry>) {
  const by = auth.currentUser?.uid;
  await updateDoc(libDoc(gameId, id), { ...patch, ...(by ? { editedBy: by } : {}), updatedAt: Date.now() });
}

/** Where pictures go: the game's assets for the GM; a player's own party folder (storage.rules). */
export function pictureFolder(gameId: string, player?: string): string {
  return player ? `games/${gameId}/party/${player}` : `games/${gameId}/assets/library`;
}

/**
 * Deletes an entry. A folder's contents move up a level first, in the same batch, so nothing is lost.
 * A person or faction takes its GM half and reputation with it.
 */
export async function deleteEntry(gameId: string, entries: Entries, id: string) {
  const kind = entries[id]?.kind;
  if (kind === "person" || kind === "faction") {
    const batch = writeBatch(db);
    batch.delete(doc(db, "games", gameId, "libraryGm", id));
    if (kind === "faction") batch.delete(doc(db, "games", gameId, "reputation", id));
    batch.delete(libDoc(gameId, id));
    return batch.commit();
  }
  if (kind !== "folder") return deleteDoc(libDoc(gameId, id));
  const batch = writeBatch(db);
  const now = Date.now();
  for (const [child, parent] of Object.entries(folderDeleteMoves(entries, id))) batch.update(libDoc(gameId, child), { parent, updatedAt: now });
  batch.delete(libDoc(gameId, id));
  await batch.commit();
}

export async function moveEntry(gameId: string, entries: Entries, id: string, folderId: string) {
  const problem = moveProblem(entries, id, folderId);
  if (problem) throw new Error(problem);
  if (parentOf(entries, entries[id]) === folderId) return;
  await updateEntry(gameId, id, { parent: folderId });
}

/**
 * Uploads a file for a new entry. Images are resized like map images and go with the game's other
 * images; PDFs go up as they are, to the library's own folder (storage.rules). Audio is refused:
 * it's added by link (createAudioLink).
 */
export async function uploadLibraryFile(gameId: string, file: File): Promise<Pick<LibraryEntry, "kind" | "url" | "contentType" | "size">> {
  const kind = fileKind(file.type);
  const problem = fileProblem(file.type, file.size);
  if (!kind || problem) throw new Error(problem);
  if (kind === "image") {
    const url = await uploadImage(`games/${gameId}/assets/library`, file, "mapImage");
    return { kind, url, contentType: file.type, size: file.size };
  }
  const ext = (file.name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] ?? "pdf").toLowerCase();
  const r = ref(storage, `games/${gameId}/library/${newId()}.${ext}`);
  await uploadFile(r, file, { contentType: file.type, cacheControl: IMAGE_CACHE_CONTROL });
  return { kind, url: await getDownloadURL(r), contentType: file.type, size: file.size };
}

const KIND_ICONS: Record<LibraryKind, LucideIcon> = { folder: Folder, doc: FileText, image: ImageIcon, pdf: BookText, audio: Music, person: User, faction: Landmark, table: Dices, encounter: Swords };

/** Each kind of library entry's icon, in the theme's colours. */
export function KindIcon({ kind }: { kind: LibraryKind }) {
  const Icon = KIND_ICONS[kind];
  return <Icon className="kind-icon" aria-hidden="true" />;
}

export function kindLabel(kind: LibraryKind): string {
  return kind === "folder" ? "Folder" : (LIBRARY_KINDS.find((k) => k.key === kind)?.label ?? kind);
}

function sizeLabel(bytes?: number): string {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * The folder tree. Folders open and close; dragging an entry onto a folder (or onto "Top level")
 * moves it there. `onMove` is left out where entries can't be moved (players, the GM screen).
 */
export function LibraryTree({
  entries,
  selected,
  onSelect,
  onMove,
  open,
  setOpen,
  names,
}: {
  entries: Entries;
  selected?: string;
  onSelect: (id: string) => void;
  onMove?: (id: string, folderId: string) => void;
  open: Set<string>;
  setOpen: (next: Set<string>) => void;
  /** Player names, to show who an entry is shared with. */
  names?: Record<string, string>;
}) {
  const [dropOn, setDropOn] = useState<string | null>(null);
  const drop = (folderId: string) =>
    onMove && {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes("text/x-library-entry")) return;
        e.preventDefault();
        setDropOn(folderId);
      },
      onDragLeave: () => setDropOn((d) => (d === folderId ? null : d)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        setDropOn(null);
        const id = e.dataTransfer.getData("text/x-library-entry");
        if (id) onMove(id, folderId);
      },
    };
  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };
  const rows = (folderId: string, depth: number): React.ReactNode =>
    childrenOf(entries, folderId).map(([id, e]) => {
      const isFolder = e.kind === "folder";
      const isOpen = open.has(id);
      return (
        <li key={id}>
          <div
            className={"lib-row" + (selected === id ? " on" : "") + (dropOn === id ? " drop" : "")}
            style={{ paddingLeft: `${0.4 + depth * 1}rem` }}
            draggable={!!onMove}
            onDragStart={(ev) => {
              ev.dataTransfer.setData("text/x-library-entry", id);
              ev.dataTransfer.effectAllowed = "move";
            }}
            {...(isFolder ? drop(id) : {})}
          >
            {isFolder ? (
              <button type="button" className="lib-twisty" aria-label={isOpen ? `Close ${e.name}` : `Open ${e.name}`} aria-expanded={isOpen} onClick={() => toggle(id)}>
                {isOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              </button>
            ) : (
              <span className="lib-twisty" aria-hidden />
            )}
            <button type="button" className="lib-row-name" aria-current={selected === id ? "true" : undefined} onClick={() => (isFolder ? (toggle(id), onSelect(id)) : onSelect(id))}>
              <KindIcon kind={e.kind} /> {e.name}
            </button>
            {names && !isFolder && e.visibility !== "gm" && (
              <span className="lib-shared" title={`Shared with ${sharingLabel(e, names)}`}>
                {e.visibility === "all" ? "Everyone" : "Shared"}
              </span>
            )}
          </div>
          {isFolder && isOpen && <ul className="plain">{rows(id, depth + 1)}</ul>}
        </li>
      );
    });
  return (
    <div className="lib-tree">
      {onMove && (
        <div className={"lib-row lib-top" + (dropOn === "" ? " drop" : "")} {...drop("")}>
          <span className="muted small">Drop here for the top level</span>
        </div>
      )}
      <ul className="plain">{rows("", 0)}</ul>
    </div>
  );
}

/** A flat list of entries (search results, a player's library), with each one's folder. */
export function EntryList({ list, entries, selected, onSelect }: { list: [string, LibraryEntry][]; entries: Entries; selected?: string; onSelect: (id: string) => void }) {
  return (
    <ul className="plain lib-tree">
      {list.map(([id, e]) => {
        const folder = entries[parentOf(entries, e)]?.name;
        return (
          <li key={id}>
            <div className={"lib-row" + (selected === id ? " on" : "")}>
              <button type="button" className="lib-row-name" aria-current={selected === id ? "true" : undefined} onClick={() => onSelect(id)}>
                <KindIcon kind={e.kind} /> {e.name}
                {folder && <span className="muted small"> · {folder}</span>}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * An entry as players see it: the document drawn, the picture, the PDF or the player. A person or
 * faction shows its card (`id` and `gameId` needed) above its description.
 */
export function EntryView({
  entry,
  entries,
  onOpen,
  gm,
  gameId,
  id,
  showRep,
}: {
  entry: LibraryEntry;
  entries?: Entries;
  onOpen?: (id: string) => void;
  gm?: boolean;
  gameId?: string;
  id?: string;
  /** Show a faction's reputation to a player ("Players can see faction reputation"). */
  showRep?: boolean;
}) {
  switch (entry.kind) {
    case "person":
    case "faction":
      return (
        <>
          {gameId && id && <PeopleCard gameId={gameId} id={id} entry={entry} entries={entries} onOpen={onOpen} gm={gm} showRep={showRep} />}
          {(entry.body || gm) && <Markdown body={entry.body ?? ""} entries={entries} onOpen={onOpen} markMissing={gm} />}
        </>
      );
    case "doc":
      return <Markdown body={entry.body ?? ""} entries={entries} onOpen={onOpen} markMissing={gm} />;
    case "image":
      return entry.url ? <img className="lib-image" src={entry.url} alt={entry.name} /> : null;
    case "pdf":
      return entry.url ? (
        <div className="lib-pdf">
          <iframe src={entry.url} title={entry.name} />
          <a href={entry.url} target="_blank" rel="noreferrer noopener">
            Open the PDF in a new tab
          </a>
        </div>
      ) : null;
    case "audio":
      return entry.url ? <AudioLinkView url={entry.url} /> : null;
    case "table":
      return <RollTableView entry={entry} entries={entries} onOpen={onOpen} />;
    case "encounter":
      return <EncounterView entry={entry} entries={entries} />;
    default:
      return null;
  }
}

/**
 * An audio entry: a player for an audio file's link (it loads only when someone presses play), or a
 * link out to YouTube or SoundCloud. The site it plays from is always shown.
 */
function AudioLinkView({ url }: { url: string }) {
  const site = linkSite(url);
  return (
    <div className="lib-audio-link">
      {linkKind(url) === "file" && <audio className="lib-audio" controls preload="none" src={url} />}
      <p className="muted small">
        Plays from {site || "an outside site"}.{" "}
        <a href={url} target="_blank" rel="noreferrer noopener">
          Open the link
        </a>
      </p>
    </div>
  );
}

/**
 * Saves an audio link as a library entry (GM only, firestore.rules), or says why it can't be: it
 * must be a secure link SoLP can play. Returns the new entry's id.
 */
export async function createAudioLink(gameId: string, raw: string, a: { name?: string; parent?: string }): Promise<string> {
  const url = audioLink(raw);
  if (!url) throw new Error("That link can't be played. Use a secure (https) link to an audio file, a YouTube video or a SoundCloud track.");
  return createEntry(gameId, "audio", { name: a.name?.trim() || linkSite(url) || "Audio", url, parent: a.parent, now: Date.now() });
}

/** Who can read an entry: only the GM, everyone, or chosen players. */
export function SharingPicker({ entry, players, onChange }: { entry: LibraryEntry; players: PlayerName[]; onChange: (s: Pick<LibraryEntry, "visibility" | "sharedWith">) => void }) {
  // "Some players" stays picked while nobody is ticked yet, though it saves as GM only.
  const [picking, setPicking] = useState(entry.visibility === "some");
  useEffect(() => setPicking(entry.visibility === "some"), [entry.visibility]);
  const mode: LibraryVisibility = picking ? "some" : entry.visibility;
  const set = (v: LibraryVisibility, who: string[] = entry.sharedWith) => {
    setPicking(v === "some");
    onChange(cleanSharing(v, who));
  };
  return (
    <fieldset className="lib-sharing">
      <legend>Who can read it</legend>
      <div className="row wrap">
        {(
          [
            ["gm", "Only me"],
            ["all", "Every player"],
            ["some", "Some players"],
          ] as const
        ).map(([v, label]) => (
          <label key={v} className={"chip" + (mode === v ? " active" : "")}>
            <input type="radio" name="lib-visibility" checked={mode === v} onChange={() => set(v)} hidden />
            {label}
          </label>
        ))}
      </div>
      {mode === "some" && (
        <div className="row wrap lib-players">
          {players.length === 0 && <span className="muted small">No players have joined yet.</span>}
          {players.map((p) => {
            const on = entry.sharedWith.includes(p.uid);
            return (
              <label key={p.uid} className="row lib-player">
                <input type="checkbox" checked={on} onChange={() => set("some", on ? entry.sharedWith.filter((u) => u !== p.uid) : [...entry.sharedWith, p.uid])} />
                {p.name}
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

const SAVE_DELAY_MS = 600;

/** Toolbar buttons that wrap the selection (or insert a line) in the document's Markdown. */
const MARKS: { label: string; title: string; apply: (sel: string) => { text: string; line?: boolean } }[] = [
  { label: "H", title: "Heading", apply: (s) => ({ text: `## ${s || "Heading"}`, line: true }) },
  { label: "B", title: "Bold", apply: (s) => ({ text: `**${s || "bold"}**` }) },
  { label: "I", title: "Italic", apply: (s) => ({ text: `*${s || "italic"}*` }) },
  { label: "• List", title: "Bulleted list", apply: (s) => ({ text: (s || "Item").split("\n").map((l) => `- ${l}`).join("\n"), line: true }) },
  { label: "1. List", title: "Numbered list", apply: (s) => ({ text: (s || "Item").split("\n").map((l, i) => `${i + 1}. ${l}`).join("\n"), line: true }) },
  { label: "❝", title: "Quote", apply: (s) => ({ text: `> ${s || "Quote"}`, line: true }) },
  { label: "Link", title: "Web link", apply: (s) => ({ text: `[${s || "text"}](https://)` }) },
  { label: "[[ ]]", title: "Link to another entry by its name", apply: (s) => ({ text: `[[${s || "Entry name"}]]` }) },
];

/** The GM's editor for one entry: its name, who can read it, its folder, and a document's text. */
export function EntryEditor({
  gameId,
  id,
  entry,
  entries,
  players,
  onOpen,
  onDeleted,
  extraActions,
  player,
  nameOf,
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  players: PlayerName[];
  onOpen: (id: string) => void;
  onDeleted: () => void;
  extraActions?: React.ReactNode;
  /**
   * A player editing shared party notes (their uid): no folders, sharing or the GM's hidden
   * details; the card and Delete only on entries they made.
   */
  player?: string;
  /** Everyone's names by uid (the GM included), for "Added by …". */
  nameOf?: Record<string, string>;
}) {
  const [name, setName] = useState(entry.name);
  const [body, setBody] = useState(entry.body ?? "");
  const [mode, setMode] = useState<"write" | "read">(hasBody(entry.kind) && !entry.body ? "write" : "read");
  const [status, setStatus] = useState("");
  const [picturing, setPicturing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef<Partial<LibraryEntry>>({});

  // A different entry, or a change saved from another tab while nothing here is unsaved.
  useEffect(() => {
    if (Object.keys(dirty.current).length) return;
    setName(entry.name);
    setBody(entry.body ?? "");
  }, [id, entry.name, entry.body]);
  useEffect(() => setMode(hasBody(entry.kind) && !entry.body ? "write" : "read"), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Save what's left when switching entries or leaving.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      const pending = dirty.current;
      dirty.current = {};
      if (Object.keys(pending).length) void updateEntry(gameId, id, pending).catch(() => {});
    },
    [gameId, id],
  );

  const save = (patch: Partial<LibraryEntry>, now = false) => {
    dirty.current = { ...dirty.current, ...patch };
    setStatus("Saving…");
    clearTimeout(timer.current);
    const run = async () => {
      const p = dirty.current;
      dirty.current = {};
      try {
        await updateEntry(gameId, id, p);
        setStatus("Saved");
      } catch (err) {
        setStatus(friendlyError(err));
      }
    };
    if (now) void run();
    else timer.current = setTimeout(run, SAVE_DELAY_MS);
  };

  const mark = (m: (typeof MARKS)[number]) => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const { text, line } = m.apply(body.slice(a, b));
    const before = body.slice(0, a);
    const pre = line && before && !before.endsWith("\n") ? "\n" : "";
    const next = (before + pre + text + body.slice(b)).slice(0, LIBRARY_BODY_MAX);
    setBody(next);
    save({ body: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + pre.length, a + pre.length + text.length);
    });
  };

  const addPicture = async (file: File | undefined) => {
    if (!file) return;
    setPicturing(true);
    try {
      const url = await uploadImage(pictureFolder(gameId, player), file, "mapImage");
      const at = area.current?.selectionStart ?? body.length;
      const snippet = `${at && body[at - 1] !== "\n" ? "\n" : ""}![${file.name.replace(/\.[^.]+$/, "")}](${url})\n`;
      const next = (body.slice(0, at) + snippet + body.slice(at)).slice(0, LIBRARY_BODY_MAX);
      setBody(next);
      save({ body: next });
    } catch (err) {
      setStatus(friendlyError(err));
    } finally {
      setPicturing(false);
    }
  };

  /** Puts the in-world date (the calendar in the GM screen's Clocks menu) where the cursor is. One read of the saved table. */
  const addDate = async () => {
    try {
      const snap = await getDoc(doc(db, "games", gameId, "table", "state"));
      const cal = (snap.data() as TableState | undefined)?.calendar;
      if (!cal) {
        setStatus("Start a calendar in the GM screen's Clocks menu first.");
        return;
      }
      const at = area.current?.selectionStart ?? body.length;
      const text = formatDateTime(cal);
      const next = (body.slice(0, at) + text + body.slice(at)).slice(0, LIBRARY_BODY_MAX);
      setBody(next);
      save({ body: next });
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };

  const names = { ...Object.fromEntries(players.map((p) => [p.uid, p.name])), ...nameOf };
  const folders = Object.entries(entries)
    .filter(([fid, e]) => e.kind === "folder" && !moveProblem(entries, id, fid))
    .sort(byFolderThenName);
  const isFolder = entry.kind === "folder";

  return (
    <article className="lib-editor">
      <header className="lib-editor-head">
        <span aria-hidden className="lib-kind-icon">
          <KindIcon kind={entry.kind} />
        </span>
        <input
          className="lib-name"
          aria-label="Name"
          value={name}
          maxLength={LIBRARY_NAME_MAX}
          onChange={(e) => {
            setName(e.target.value);
            save({ name: cleanName(e.target.value, entry.name) });
          }}
        />
        <span className={"save-state" + (status === "Saved" ? " saved" : "")} role="status">
          {status}
        </span>
      </header>

      <div className="row wrap lib-meta">
        {!player && (
        <label className="row">
          <span className="muted small">Folder</span>
          <select
            value={parentOf(entries, entry)}
            onChange={async (e) => {
              try {
                await moveEntry(gameId, entries, id, e.target.value);
              } catch (err) {
                setStatus(friendlyError(err));
              }
            }}
          >
            <option value="">Top level</option>
            {folders.map(([fid, f]) => (
              <option key={fid} value={fid}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        )}
        {!isFolder && (
          <span className="muted small">
            {kindLabel(entry.kind)}
            {entry.size ? ` · ${sizeLabel(entry.size)}` : ""}
          </span>
        )}
        {editedLabel(entry, names) && <span className="muted small lib-edited">{editedLabel(entry, names)}</span>}
        <span className="grow" />
        {extraActions}
        {(!player || partyOwns(entry, player)) && (
        <DeleteEntry
          isFolder={isFolder}
          onConfirm={async () => {
            try {
              clearTimeout(timer.current);
              dirty.current = {};
              await deleteEntry(gameId, entries, id);
              onDeleted();
            } catch (err) {
              setStatus(friendlyError(err));
            }
          }}
        />
        )}
      </div>

      {player ? (
        <p className="muted small">Shared with everyone in the game. Anyone in the party can edit the name and description.</p>
      ) : isFolder ? (
        <p className="muted">
          Folders are yours alone: players never see them, only the entries you share. Drag entries onto a folder in the list to file them, or pick a folder
          above.
        </p>
      ) : entry.kind === "encounter" ? (
        <p className="muted">Encounters are yours alone: players never see your plans. Place one from the Library menu on your GM screen.</p>
      ) : (
        <SharingPicker entry={entry} players={players} onChange={(s) => save(s, true)} />
      )}

      {!player && !isFolder && (
        <>
          <TagsField tags={entry.tags ?? []} entries={entries} onChange={(tags) => save({ tags }, true)} />
          {entry.visibility !== "gm" && (entry.tags ?? []).length > 0 && <p className="muted small lib-tags-note">Players who can read this entry can see its tags too.</p>}
        </>
      )}

      {player && (entry.kind === "person" || entry.kind === "faction") &&
        (partyOwns(entry, player) ? (
          <PartyCardEditor gameId={gameId} id={id} entry={entry} entries={entries} player={player} setStatus={setStatus} />
        ) : (
          <PeopleCard gameId={gameId} id={id} entry={entry} entries={entries} onOpen={onOpen} />
        ))}
      {!player && entry.kind === "person" && <PersonPanel gameId={gameId} id={id} entry={entry} entries={entries} setStatus={setStatus} />}
      {!player && entry.kind === "faction" && <FactionPanel gameId={gameId} id={id} entry={entry} entries={entries} setStatus={setStatus} onOpen={onOpen} />}

      {hasBody(entry.kind) ? (
        <>
          {entry.kind !== "doc" && <h3 className="people-desc-head">Description</h3>}
          <div className="row wrap lib-doc-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "write"} className={"chip" + (mode === "write" ? " active" : "")} onClick={() => setMode("write")}>
              Write
            </button>
            <button type="button" role="tab" aria-selected={mode === "read"} className={"chip" + (mode === "read" ? " active" : "")} onClick={() => setMode("read")}>
              Read
            </button>
          </div>
          {mode === "write" ? (
            <div className="lib-write">
              <div className="row wrap lib-marks" role="toolbar" aria-label="Formatting">
                {MARKS.map((m) => (
                  <button key={m.title} type="button" title={m.title} aria-label={m.title} onClick={() => mark(m)}>
                    {m.label}
                  </button>
                ))}
                {!player && (
                  <button type="button" title="Add the in-world date and time from your calendar" onClick={() => void addDate()}>
                    Date
                  </button>
                )}
                <label className="button-like" title="Add a picture">
                  {picturing ? "Uploading…" : "Picture"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    hidden
                    disabled={picturing}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      void addPicture(f);
                    }}
                  />
                </label>
              </div>
              <textarea
                ref={area}
                className="lib-body"
                aria-label="Document text"
                value={body}
                maxLength={LIBRARY_BODY_MAX}
                placeholder={"Write here. # for a heading, **bold**, *italics*, - for a list, and [[Entry name]] to link another entry."}
                onChange={(e) => {
                  setBody(e.target.value);
                  save({ body: e.target.value });
                }}
              />
            </div>
          ) : (
            <Markdown body={body} entries={entries} onOpen={onOpen} markMissing />
          )}
        </>
      ) : entry.kind === "table" && !player ? (
        <RollTableEditor gameId={gameId} id={id} entry={entry} entries={entries} onOpen={onOpen} onChange={(rolls) => save({ rolls })} />
      ) : entry.kind === "encounter" && !player ? (
        <EncounterEditor gameId={gameId} id={id} entry={entry} entries={entries} onChange={(encounter) => save({ encounter })} />
      ) : (
        !isFolder && <EntryView entry={entry} entries={entries} onOpen={onOpen} gm />
      )}
    </article>
  );
}

function DeleteEntry({ isFolder, onConfirm }: { isFolder: boolean; onConfirm: () => void }) {
  return (
    <ConfirmButton className="danger" confirmLabel="Delete?" confirmHint={isFolder ? "What's inside moves up a level" : "This can't be undone"} onConfirm={onConfirm} ms={2500}>
      {isFolder ? "Delete folder" : "Delete"}
    </ConfirmButton>
  );
}
