// Private messages (shared/messages.ts): the GM screen's Messages menu and the phone's Messages
// button, both with unread counts. Everything goes through Firestore; nothing touches the table.
import { Camera, FileText, Mail, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, limitToLast, onSnapshot, orderBy, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { newId } from "../../../shared/id.ts";
import type { LibraryEntry } from "../../../shared/library.ts";
import {
  cleanAttachment,
  cleanText,
  directThread,
  isUnread,
  lastOf,
  POSTS_SHOWN,
  sortThreads,
  threadMembers,
  threadName,
  unreadCount,
  type Attachment,
  type MessagePost,
  type MessageThread,
} from "../../../shared/messages.ts";
import { playersCanMessageGm, type GameDoc } from "../../../shared/types.ts";
import { db, friendlyError } from "../../firebase.ts";
import { uploadImage, IMAGE_ACCEPT } from "../ImageUpload.tsx";
import { Markdown } from "../library/Markdown.tsx";
import { useGmLibrary } from "../library/LibraryParts.tsx";
import { Overlay } from "../player/Overlay.tsx";
import { InlineLoader, Skeleton } from "../feedback/Loader.tsx";

type Threads = Record<string, MessageThread>;

const threadRef = (gameId: string, id: string) => doc(db, "games", gameId, "messages", id);

/** The threads you're in (all of them, for the GM), live. */
export function useThreads(gameId: string, uid: string | undefined, isGm: boolean): Threads | undefined {
  const [threads, setThreads] = useState<Threads | undefined>(undefined);
  useEffect(() => {
    if (!gameId || !uid) return setThreads(undefined);
    const col = collection(db, "games", gameId, "messages");
    return onSnapshot(
      isGm ? col : query(col, where("members", "array-contains", uid)),
      (snap) => setThreads(Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as MessageThread]))),
      () => setThreads({}),
    );
  }, [gameId, uid, isGm]);
  return threads;
}

export { unreadCount };

/** One thread's newest messages, live. */
function usePosts(gameId: string, threadId: string | null): [string, MessagePost][] | undefined {
  const [posts, setPosts] = useState<[string, MessagePost][] | undefined>(undefined);
  useEffect(() => {
    if (!threadId) return setPosts(undefined);
    setPosts(undefined);
    return onSnapshot(
      query(collection(db, "games", gameId, "messages", threadId, "posts"), orderBy("at"), limitToLast(POSTS_SHOWN)),
      (snap) => setPosts(snap.docs.map((d) => [d.id, d.data() as MessagePost])),
      () => setPosts([]),
    );
  }, [gameId, threadId]);
  return posts;
}

/** Sends a message: the post, plus the thread's preview and your read mark, in one batch. */
async function send(gameId: string, threadId: string, post: MessagePost) {
  const batch = writeBatch(db);
  batch.set(doc(db, "games", gameId, "messages", threadId, "posts", newId()), post);
  batch.update(threadRef(gameId, threadId), { last: lastOf(post), [`readAt.${post.by}`]: post.at, updatedAt: post.at });
  await batch.commit();
}

/**
 * The list of threads and one open thread. `entries` (the GM's library) lets the GM attach an entry;
 * `onOpenEntry` opens one a message points to.
 */
export function MessagesPanel({
  gameId,
  game,
  uid,
  isGm,
  threads,
  entries,
  onOpenEntry,
}: {
  gameId: string;
  game: GameDoc;
  uid: string;
  isGm: boolean;
  threads: Threads | undefined;
  entries?: Record<string, LibraryEntry>;
  onOpenEntry?: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const names = Object.fromEntries(Object.entries(game.members).map(([u, m]) => [u, m.displayName]));
  const canWrite = isGm || playersCanMessageGm(game);
  if (threads === undefined) return <Skeleton rows={4} />;
  if (open && threads[open]) {
    return <ThreadView gameId={gameId} id={open} thread={threads[open]} uid={uid} names={names} canWrite={canWrite} isGm={isGm} entries={entries} onOpenEntry={onOpenEntry} onBack={() => setOpen(null)} />;
  }
  if (starting) return <NewThread gameId={gameId} game={game} uid={uid} isGm={isGm} threads={threads} onDone={(id) => (setStarting(false), id && setOpen(id))} />;
  const list = sortThreads(threads);
  return (
    <div className="messages stack">
      {canWrite && (
        <button type="button" className="go" onClick={() => setStarting(true)}>
          {isGm ? "New message" : "Message the GM"}
        </button>
      )}
      {!canWrite && <p className="muted small">Your GM's messages show here. Your GM hasn't turned on replies.</p>}
      {list.length === 0 && <p className="muted">No messages yet.</p>}
      <ul className="plain thread-list">
        {list.map(([id, t]) => (
          <li key={id}>
            <button type="button" className={`thread-row${isUnread(t, uid) ? " unread" : ""}`} onClick={() => setOpen(id)}>
              <span className="thread-name">
                {threadName(t, uid, names)}
                {t.members.length > 2 && <span className="muted small"> · {t.members.length - 1} players</span>}
              </span>
              <span className="muted small thread-preview">{t.last ? `${t.last.by === uid ? "You: " : ""}${t.last.text}` : "No messages yet"}</span>
              {isUnread(t, uid) && <span className="unread-dot" aria-label="Unread" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Starting a thread: the GM picks one player or a group; a player writes to the GM. */
function NewThread({ gameId, game, uid, isGm, threads, onDone }: { gameId: string; game: GameDoc; uid: string; isGm: boolean; threads: Threads; onDone: (id?: string) => void }) {
  const players = Object.entries(game.members).filter(([, m]) => m.role === "player").map(([u]) => u);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const start = async (e?: FormEvent) => {
    e?.preventDefault();
    // A co-GM starts threads for the GMs: they read every thread, so the owner stands in as the GM in it.
    const members = threadMembers(game.gmId, isGm ? game.gmId : uid, picked, players);
    if (!members.length) return setError(isGm ? "Pick at least one player." : "You're not in this game any more.");
    // One-to-one threads are kept: a new message to the same person goes on there.
    const other = members.length === 2 ? members.find((m) => m !== game.gmId)! : "";
    const existing = other && !title.trim() ? directThread(threads, game.gmId, other) : undefined;
    if (existing) return onDone(existing);
    try {
      const id = newId();
      const now = Date.now();
      const t: MessageThread = { members, createdBy: uid, createdAt: now, updatedAt: now, ...(members.length > 2 && title.trim() ? { title: title.trim().slice(0, 60) } : {}) };
      await setDoc(threadRef(gameId, id), t);
      onDone(id);
    } catch (err) {
      setError(friendlyError(err));
    }
  };
  useEffect(() => {
    if (!isGm) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!isGm) return <p className="muted">{error || "Opening…"}</p>;
  return (
    <form className="stack messages" onSubmit={start}>
      <fieldset className="stack">
        <legend>To</legend>
        {players.length === 0 && <p className="muted small">No players in this game yet.</p>}
        {players.map((u) => (
          <label key={u} className="row">
            <input type="checkbox" checked={picked.includes(u)} onChange={(e) => setPicked(e.target.checked ? [...picked, u] : picked.filter((x) => x !== u))} />
            {game.members[u].displayName}
          </label>
        ))}
      </fieldset>
      {picked.length > 1 && (
        <label>
          Group name (optional)
          <input value={title} maxLength={60} placeholder={picked.map((u) => game.members[u].displayName).join(", ")} onChange={(e) => setTitle(e.target.value)} />
        </label>
      )}
      <p className="muted small">Only you and the players you pick read it. Players never message each other.</p>
      <div className="row">
        <button type="button" onClick={() => onDone()}>
          Cancel
        </button>
        <span className="grow" />
        <button className="go" disabled={!picked.length}>
          Start
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

const timeOf = (at: number) => new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }).format(at);

function ThreadView({
  gameId,
  id,
  thread,
  uid,
  names,
  canWrite,
  isGm,
  entries,
  onOpenEntry,
  onBack,
}: {
  gameId: string;
  id: string;
  thread: MessageThread;
  uid: string;
  names: Record<string, string>;
  canWrite: boolean;
  isGm: boolean;
  entries?: Record<string, LibraryEntry>;
  onOpenEntry?: (id: string) => void;
  onBack: () => void;
}) {
  const posts = usePosts(gameId, id);
  const [text, setText] = useState("");
  const [attachment, setAttachment] = useState<Attachment | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  // Reading it marks it read (one small write, only when something new came in).
  useEffect(() => {
    if (isUnread(thread, uid)) updateDoc(threadRef(gameId, id), { [`readAt.${uid}`]: thread.last!.at }).catch(() => {});
  }, [gameId, id, thread, uid]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [posts?.length]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = cleanText(text);
    const att = cleanAttachment(attachment);
    if (!body && !att) return;
    setBusy(true);
    setError("");
    try {
      await send(gameId, id, { by: uid, text: body, at: Date.now(), ...(att ? { attachment: att } : {}) });
      setText("");
      setAttachment(undefined);
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  };
  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setAttachment({ kind: "image", url: await uploadImage(`games/${gameId}/users/${uid}/messages`, file, "popup") });
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  };
  const docs = entries ? Object.entries(entries).filter(([, e]) => e.kind !== "folder" && e.kind !== "encounter").sort(([, a], [, b]) => a.name.localeCompare(b.name)) : [];

  return (
    <div className="messages thread-view">
      <div className="row-between">
        <button type="button" className="link" onClick={onBack}>
          ← All messages
        </button>
        <strong>{threadName(thread, uid, names)}</strong>
      </div>
      {thread.members.length > 2 && <p className="muted small">With {thread.members.filter((u) => u !== uid).map((u) => names[u] ?? "a former player").join(", ")}</p>}
      <div className="post-list" aria-live="polite">
        {posts === undefined && <InlineLoader />}
        {posts?.length === 0 && <p className="muted small">No messages yet.</p>}
        {posts?.map(([pid, p]) => (
          <div key={pid} className={`post${p.by === uid ? " mine" : ""}`}>
            <span className="muted small">
              {p.by === uid ? "You" : (names[p.by] ?? "A former player")} · {timeOf(p.at)}
            </span>
            {p.text && <Markdown body={p.text} />}
            {p.attachment?.kind === "image" && <img className="post-image" src={p.attachment.url} alt="" />}
            {p.attachment?.kind === "entry" && (
              <button type="button" className="chip" onClick={() => p.attachment?.kind === "entry" && onOpenEntry?.(p.attachment.id)} disabled={!onOpenEntry}>
                <FileText aria-hidden="true" /> {p.attachment.name}
              </button>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      {canWrite ? (
        <form className="stack composer" onSubmit={submit}>
          {attachment && (
            <div className="row attachment-chip">
              <span className="chip static">{attachment.kind === "image" ? <><Camera aria-hidden="true" /> Image attached</> : <><FileText aria-hidden="true" /> {attachment.name}</>}</span>
              <button type="button" className="icon" aria-label="Remove attachment" onClick={() => setAttachment(undefined)}>
                <X aria-hidden="true" />
              </button>
            </div>
          )}
          <textarea rows={2} value={text} maxLength={2000} placeholder="Write a message" aria-label="Message" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.currentTarget.form?.requestSubmit()} />
          <div className="row wrap">
            <label className="button-like file-pick">
              Image
              <input type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
            </label>
            {isGm && docs.length > 0 && (
              <select
                aria-label="Attach a library entry"
                value=""
                onChange={(e) => {
                  const entry = entries?.[e.target.value];
                  if (entry) setAttachment({ kind: "entry", id: e.target.value, name: entry.name });
                }}
              >
                <option value="">Attach from the library…</option>
                {docs.map(([eid, e]) => (
                  <option key={eid} value={eid}>
                    {e.name}
                    {e.visibility === "gm" ? " (only you)" : ""}
                  </option>
                ))}
              </select>
            )}
            <span className="grow" />
            <button className="go" disabled={busy || (!text.trim() && !attachment)}>
              {busy ? "Sending…" : "Send"}
            </button>
          </div>
          {isGm && attachment?.kind === "entry" && entries?.[attachment.id]?.visibility === "gm" && (
            <p className="muted small">Players can open this only once you share it in the library.</p>
          )}
        </form>
      ) : (
        <p className="muted small">Your GM hasn't turned on replies.</p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** The phone's Messages button, with its unread count, and the messages in a popup. */
export function PhoneMessages({ gameId, game, uid }: { gameId: string; game: GameDoc; uid: string }) {
  const threads = useThreads(gameId, uid, false);
  const [open, setOpen] = useState(false);
  // An attached library entry, read when opened (players read it once it's shared with them).
  const [reading, setReading] = useState<{ entry?: LibraryEntry | null } | null>(null);
  const onOpenEntry = (id: string) => {
    setReading({});
    getDoc(doc(db, "games", gameId, "library", id)).then(
      (snap) => setReading({ entry: (snap.data() as LibraryEntry | undefined) ?? null }),
      () => setReading({ entry: null }),
    );
  };
  const unread = unreadCount(threads, uid);
  // A player with no messages and no way to write sees no button.
  if (!threads || (!Object.keys(threads).length && !playersCanMessageGm(game))) return null;
  return (
    <>
      <button type="button" className="messages-button act" aria-label="Messages" onClick={() => setOpen(true)}>
        <Mail aria-hidden="true" />
        <span className="act-label">Messages</span>
        {unread > 0 && (
          <span className="count-badge" aria-label={`${unread} unread`}>
            {unread}
          </span>
        )}
      </button>
      {open && (
        <Overlay title="Messages" onClose={() => setOpen(false)}>
          <MessagesPanel gameId={gameId} game={game} uid={uid} isGm={false} threads={threads} onOpenEntry={onOpenEntry} />
        </Overlay>
      )}
      {reading && <EntryReader entry={reading.entry} onClose={() => setReading(null)} />}
    </>
  );
}

/** An attached library entry, opened from a message. */
export function EntryReader({ entry, onClose }: { entry: LibraryEntry | null | undefined; onClose: () => void }) {
  return (
    <Overlay title={entry?.name ?? "Library entry"} onClose={onClose}>
      {entry === undefined && <InlineLoader />}
      {entry === null && <p className="muted">This isn't shared with you yet.</p>}
      {entry?.url && entry.kind === "image" && <img className="post-image" src={entry.url} alt="" />}
      {entry && <Markdown body={entry.body ?? ""} />}
    </Overlay>
  );
}

/** The GM screen's Messages menu: the library is read only while it's open, for attachments. */
export function GmMessagesMenu({ gameId, game, uid, threads }: { gameId: string; game: GameDoc; uid: string; threads: Threads | undefined }) {
  const entries = useGmLibrary(gameId);
  return (
    <MessagesPanel
      gameId={gameId}
      game={game}
      uid={uid}
      isGm
      threads={threads}
      entries={entries}
      onOpenEntry={(id) => window.open(`/library/${gameId}?entry=${encodeURIComponent(id)}`, "_blank", "noopener")}
    />
  );
}
