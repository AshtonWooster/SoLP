import { useEffect, useRef, useState } from "react";
import { doc, setDoc, writeBatch } from "firebase/firestore";
import type { LibraryEntry } from "../../../shared/library.ts";
import {
  cleanCard,
  cleanGmDoc,
  halfFromCard,
  cleanRep,
  factionCard,
  GM_NOTES_MAX,
  isRevealed,
  type LibraryGmDoc,
  PERSON_PARTS,
  type PersonPart,
  type PersonProfile,
  PROFILE_TEXT_MAX,
  peopleBoard,
  publicCard,
  type PublicCard,
  REP_LABEL_MAX,
  REP_MAX,
  REP_MIN,
  type Reputation,
  repLabel,
  repNumber,
  shiftRep,
  tiesOf,
  type FactionOf,
} from "../../../shared/people.ts";
import type { NpcTemplate } from "../../../shared/character.ts";
import { useCollection, useDoc } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { uploadImage } from "../ImageUpload.tsx";
import { type Entries, pictureFolder, updateEntry } from "./LibraryParts.tsx";
import { InlineLoader } from "../feedback/Loader.tsx";

const gmDoc = (gameId: string, id: string) => doc(db, "games", gameId, "libraryGm", id);
const repDoc = (gameId: string, id: string) => doc(db, "games", gameId, "reputation", id);
const libDoc = (gameId: string, id: string) => doc(db, "games", gameId, "library", id);

/** The GM's half of one person or faction. */
export function useGmHalf(gameId: string, id: string | undefined): { data: LibraryGmDoc; loading: boolean; exists: boolean } {
  const live = useDoc<LibraryGmDoc>(id ? `games/${gameId}/libraryGm/${id}` : null);
  return { data: cleanGmDoc(live.data), loading: live.loading, exists: !!live.data };
}

/** Every person's and faction's GM half, for the board (one small document each). */
export function useGmHalves(gameId: string | null): Record<string, LibraryGmDoc> | undefined {
  return useCollection<LibraryGmDoc>(gameId ? `games/${gameId}/libraryGm` : null);
}

/** A faction's reputation. Undefined while loading, or when players aren't allowed to see it. */
export function useReputation(gameId: string, factionId: string | undefined): Reputation | undefined {
  const live = useDoc<Reputation>(factionId ? `games/${gameId}/reputation/${factionId}` : null);
  if (!factionId || live.loading || live.error) return undefined;
  return cleanRep(live.data);
}

/**
 * Saves a person's GM half and, in the same batch, the card players read: only the parts the GM
 * shows (publicCard), so a hidden part is never written where players can read it.
 */
async function savePerson(gameId: string, id: string, half: LibraryGmDoc) {
  const clean = cleanGmDoc(half);
  const batch = writeBatch(db);
  batch.set(gmDoc(gameId, id), clean);
  batch.update(libDoc(gameId, id), { card: publicCard(clean.profile, clean.reveal), updatedAt: Date.now() });
  await batch.commit();
}

/** Which faction each person is in, for the GM: from their profile, which players may not see. */
export function gmFactionOf(halves: Record<string, LibraryGmDoc> | undefined): FactionOf {
  return (id, e) => halves?.[id]?.profile?.faction ?? e.card?.faction;
}

const SAVE_DELAY_MS = 600;

/** Debounced saving of a GM half, so typing doesn't write on every key. */
function useHalfSaver(save: (half: LibraryGmDoc) => Promise<void>, setStatus: (s: string) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<LibraryGmDoc | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (pending.current) void saveRef.current(pending.current).catch(() => {});
    },
    [],
  );
  return (half: LibraryGmDoc, now = false) => {
    pending.current = half;
    setStatus("Saving…");
    clearTimeout(timer.current);
    const run = async () => {
      const h = pending.current;
      pending.current = null;
      if (!h) return;
      try {
        await saveRef.current(h);
        setStatus("Saved");
      } catch (err) {
        setStatus(friendlyError(err));
      }
    };
    if (now) void run();
    else timer.current = setTimeout(run, SAVE_DELAY_MS);
  };
}

function PictureField({
  gameId,
  label,
  url,
  onUrl,
  setStatus,
  player,
}: {
  gameId: string;
  label: string;
  url?: string;
  onUrl: (url: string) => void;
  setStatus: (s: string) => void;
  player?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="people-picture">
      {url ? <img src={url} alt="" /> : <div className="people-picture-empty muted small">No {label.toLowerCase()}</div>}
      <div className="row wrap">
        <label className={"button-like" + (busy ? " disabled" : "")}>
          {busy ? "Uploading…" : url ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setBusy(true);
              try {
                onUrl(await uploadImage(pictureFolder(gameId, player), f, "portrait"));
              } catch (err) {
                setStatus(friendlyError(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {url && (
          <button type="button" className="link small" onClick={() => onUrl("")}>
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

/** The GM's fields for a person: portrait, role, faction, place, how they met, and what players see. */
export function PersonPanel({ gameId, id, entry, entries, setStatus }: { gameId: string; id: string; entry: LibraryEntry; entries: Entries; setStatus: (s: string) => void }) {
  const half0 = useGmHalf(gameId, id);
  const loading = half0.loading;
  // A person a player added has no hidden profile yet: start from their card, all of it shown.
  const data = half0.exists || !entry.card ? half0.data : halfFromCard(entry.card);
  const templates = useCollection<NpcTemplate>(`games/${gameId}/enemies`);
  const [half, setHalf] = useState<LibraryGmDoc>(data);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current && !loading) setHalf(data);
  }, [loading, JSON.stringify(data)]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useHalfSaver((h) => savePerson(gameId, id, h), setStatus);
  const change = (next: LibraryGmDoc, now = false) => {
    touched.current = true;
    setHalf(next);
    save(next, now);
  };
  const profile = half.profile ?? {};
  const setField = (k: keyof PersonProfile, v: string, now = false) => change({ ...half, profile: { ...profile, [k]: v } }, now);
  const setShown = (part: PersonPart, on: boolean) => change({ ...half, reveal: { ...half.reveal, [part]: on } }, true);
  const factions = Object.entries(entries)
    .filter(([, e]) => e.kind === "faction")
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  if (loading) return <InlineLoader />;

  return (
    <section className="people-panel" aria-label="Person details">
      <PictureField gameId={gameId} label="Portrait" url={profile.portrait} onUrl={(u) => setField("portrait", u, true)} setStatus={setStatus} />
      <div className="people-fields">
        <label>
          <span className="muted small">Role</span>
          <input value={profile.role ?? ""} maxLength={PROFILE_TEXT_MAX} placeholder="Fixer, workshop owner, Office director…" onChange={(e) => setField("role", e.target.value)} />
        </label>
        <label>
          <span className="muted small">Faction</span>
          <select value={profile.faction ?? ""} onChange={(e) => setField("faction", e.target.value, true)}>
            <option value="">None</option>
            {factions.map(([fid, f]) => (
              <option key={fid} value={fid}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Location</span>
          <input value={profile.location ?? ""} maxLength={PROFILE_TEXT_MAX} placeholder="Where they're found" onChange={(e) => setField("location", e.target.value)} />
        </label>
        <label>
          <span className="muted small">Where you met</span>
          <input value={profile.met ?? ""} maxLength={PROFILE_TEXT_MAX} placeholder="Session 3, at the noodle shop" onChange={(e) => setField("met", e.target.value)} />
        </label>
        <label>
          <span className="muted small">Fights as</span>
          <select value={profile.npc ?? ""} onChange={(e) => setField("npc", e.target.value, true)}>
            <option value="">No character</option>
            {Object.entries(templates ?? {})
              .sort(([, a], [, b]) => (a.name ?? "").localeCompare(b.name ?? ""))
              .map(([tid, t]) => (
                <option key={tid} value={tid}>
                  {t.name || "Unnamed character"}
                </option>
              ))}
          </select>
        </label>
        <p className="muted small">With a character picked, the Library menu on the GM screen can place them on the map in one click.</p>
      </div>
      <fieldset className="people-reveal">
        <legend>Shown to players</legend>
        <p className="muted small">Once you share this person, players see their name, description and only the parts ticked here. Your notes are never shown.</p>
        {PERSON_PARTS.map((p) => (
          <label key={p.key} className="row">
            <input type="checkbox" checked={isRevealed(half.reveal, p.key)} onChange={(e) => setShown(p.key, e.target.checked)} />
            {p.label}
          </label>
        ))}
      </fieldset>
      <GmNotes notes={half.notes ?? ""} onChange={(notes) => change({ ...half, notes })} />
    </section>
  );
}

/** The GM's fields for a faction: emblem, the party's reputation, members and private notes. */
export function FactionPanel({
  gameId,
  id,
  entry,
  entries,
  setStatus,
  onOpen,
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  setStatus: (s: string) => void;
  onOpen: (id: string) => void;
}) {
  const { data, loading } = useGmHalf(gameId, id);
  const halves = useGmHalves(gameId);
  const rep = useReputation(gameId, id) ?? cleanRep(undefined);
  const [notes, setNotes] = useState(data.notes ?? "");
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current && !loading) setNotes(data.notes ?? "");
  }, [loading, data.notes]);
  const save = useHalfSaver(async (h) => void (await setDoc(gmDoc(gameId, id), { notes: h.notes ?? "" })), setStatus);
  const saveRep = async (next: Reputation) => {
    try {
      await setDoc(repDoc(gameId, id), next);
      setStatus("Saved");
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  const setEmblem = async (url: string) => {
    try {
      const batch = writeBatch(db);
      batch.update(libDoc(gameId, id), { card: factionCard(url), updatedAt: Date.now() });
      await batch.commit();
      setStatus("Saved");
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  const members = peopleBoard(entries, gmFactionOf(halves)).find((c) => c.faction === id)?.members ?? [];

  return (
    <section className="people-panel" aria-label="Faction details">
      <PictureField gameId={gameId} label="Emblem" url={entry.card?.emblem} onUrl={(u) => void setEmblem(u)} setStatus={setStatus} />
      <div className="people-fields">
        <RepMeter rep={rep} onShift={(by) => void saveRep(shiftRep(rep, by))} />
        <details className="people-rep-labels">
          <summary className="small">Name the steps</summary>
          <div className="people-rep-grid">
            {rep.labels.map((l, i) => (
              <label key={i} className="row">
                <span className="muted small people-rep-n">{repNumber(REP_MIN + i)}</span>
                <input
                  defaultValue={l}
                  maxLength={REP_LABEL_MAX}
                  aria-label={`Label for ${repNumber(REP_MIN + i)}`}
                  onBlur={(e) => {
                    const labels = [...rep.labels];
                    labels[i] = e.target.value;
                    if (labels[i] !== l) void saveRep(cleanRep({ ...rep, labels }));
                  }}
                />
              </label>
            ))}
          </div>
        </details>
        <div>
          <span className="muted small">Members</span>
          {members.length ? (
            <ul className="plain people-members">
              {members.map(([pid, p]) => (
                <li key={pid}>
                  <button type="button" className="link" onClick={() => onOpen(pid)}>
                    {p.name}
                  </button>
                  {halves?.[pid]?.profile?.role && <span className="muted small"> · {halves[pid].profile!.role}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nobody yet. Pick this faction on a person to add them.</p>
          )}
        </div>
      </div>
      <GmNotes
        notes={notes}
        onChange={(n) => {
          touched.current = true;
          setNotes(n);
          save({ notes: n });
        }}
      />
    </section>
  );
}

function GmNotes({ notes, onChange }: { notes: string; onChange: (notes: string) => void }) {
  return (
    <label className="people-notes">
      <span className="muted small">Your notes (never shown to players)</span>
      <textarea value={notes} maxLength={GM_NOTES_MAX} rows={4} placeholder="Secrets, plans, what they want" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** The reputation meter: one pip per step, the current one lit, with its label. */
export function RepMeter({ rep, onShift }: { rep: Reputation; onShift?: (by: number) => void }) {
  const steps = Array.from({ length: REP_MAX - REP_MIN + 1 }, (_, i) => REP_MIN + i);
  return (
    <div className="people-rep" aria-label={`Reputation ${repNumber(rep.value)}: ${repLabel(rep)}`}>
      <span className="muted small">Reputation with the party</span>
      <div className="row people-rep-row">
        {onShift && (
          <button type="button" aria-label="Lower reputation" disabled={rep.value <= REP_MIN} onClick={() => onShift(-1)}>
            −
          </button>
        )}
        <div className="people-rep-pips" aria-hidden>
          {steps.map((s) => (
            <span key={s} className={"people-rep-pip" + (s === rep.value ? " on" : "") + (s < 0 ? " neg" : s > 0 ? " pos" : "")} title={rep.labels[s - REP_MIN]} />
          ))}
        </div>
        {onShift && (
          <button type="button" aria-label="Raise reputation" disabled={rep.value >= REP_MAX} onClick={() => onShift(1)}>
            +
          </button>
        )}
        <strong className="people-rep-label">
          {repNumber(rep.value)} {repLabel(rep)}
        </strong>
      </div>
    </div>
  );
}

/**
 * A person's or faction's card above its description. Players see the card on the entry (only what
 * the GM shows); the GM sees their whole profile, with the parts players can't see marked.
 */
export function PeopleCard({
  gameId,
  entry,
  entries,
  onOpen,
  gm,
  showRep,
  id,
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries?: Entries;
  onOpen?: (id: string) => void;
  gm?: boolean;
  showRep?: boolean;
}) {
  const half = useGmHalf(gameId, gm && entry.kind === "person" ? id : undefined);
  const rep = useReputation(gameId, entry.kind === "faction" && (gm || showRep) ? id : undefined);
  const factionLink = (fid?: string) => {
    const f = fid ? entries?.[fid] : undefined;
    if (!f || f.kind !== "faction") return null;
    return onOpen ? (
      <button type="button" className="link" onClick={() => onOpen(fid!)}>
        {f.name}
      </button>
    ) : (
      f.name
    );
  };
  if (entry.kind === "faction") {
    const members = entries ? peopleBoard(entries).find((c) => c.faction === id)?.members ?? [] : [];
    return (
      <div className="people-card">
        {entry.card?.emblem && <img className="people-card-pic" src={entry.card.emblem} alt="" />}
        <div className="people-card-body">
          {rep && <RepMeter rep={rep} />}
          {!gm && members.length > 0 && (
            <p>
              <span className="muted small">Members: </span>
              {members.map(([pid, p], i) => (
                <span key={pid}>
                  {i > 0 && ", "}
                  {onOpen ? (
                    <button type="button" className="link" onClick={() => onOpen(pid)}>
                      {p.name}
                    </button>
                  ) : (
                    p.name
                  )}
                </span>
              ))}
            </p>
          )}
        </div>
      </div>
    );
  }
  const shown = (part: PersonPart) => !gm || isRevealed(half.data.reveal, part);
  const src = gm ? (half.data.profile ?? {}) : (entry.card ?? {});
  const hiddenTag = (part: PersonPart) => (shown(part) ? null : <span className="people-hidden"> hidden from players</span>);
  const rows: [PersonPart, string, React.ReactNode][] = [
    ["role", "Role", src.role],
    ["faction", "Faction", factionLink(src.faction)],
    ["location", "Location", src.location],
    ["met", "Where you met", src.met],
  ];
  return (
    <div className="people-card">
      {src.portrait && (
        <div className="people-card-pic-wrap">
          <img className="people-card-pic" src={src.portrait} alt="" />
          {gm && hiddenTag("portrait")}
        </div>
      )}
      <dl className="people-card-body">
        {rows
          .filter(([, , v]) => v)
          .map(([part, label, v]) => (
            <div key={part}>
              <dt className="muted small">{label}</dt>
              <dd>
                {v}
                {gm && hiddenTag(part)}
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

/**
 * The relationship board: a column per faction with its members, then everyone in no faction.
 * Each card names who that person's description links to. The GM's board places people by their
 * profile; a player's only by what's shown to them.
 */
export function PeopleBoard({
  gameId,
  entries,
  gm,
  onOpen,
  showRep,
}: {
  gameId: string;
  entries: Entries;
  gm?: boolean;
  onOpen: (id: string) => void;
  showRep?: boolean;
}) {
  const halves = useGmHalves(gm ? gameId : null);
  if (gm && !halves) return <InlineLoader />;
  const cols = peopleBoard(entries, gm ? gmFactionOf(halves) : undefined);
  if (!cols.length) return <p className="muted">{gm ? "No people or factions yet. Add them from Documents & files with + Person and + Faction." : "Nobody has been shared with you yet."}</p>;
  const portrait = (pid: string, e: LibraryEntry) => (gm ? halves?.[pid]?.profile?.portrait : e.card?.portrait);
  const role = (pid: string, e: LibraryEntry) => (gm ? halves?.[pid]?.profile?.role : e.card?.role);
  return (
    <div className="people-board">
      {cols.map((c) => (
        <section key={c.faction || "-"} className="people-col panel">
          <header className="people-col-head">
            {c.faction && entries[c.faction]?.card?.emblem && <img src={entries[c.faction].card!.emblem} alt="" />}
            {c.faction ? (
              <button type="button" className="link" onClick={() => onOpen(c.faction)}>
                <h3>{c.name}</h3>
              </button>
            ) : (
              <h3 className="muted">{c.name}</h3>
            )}
          </header>
          {c.faction && (gm || showRep) && <BoardRep gameId={gameId} factionId={c.faction} />}
          <ul className="plain people-col-list">
            {c.members.map(([pid, p]) => {
              const ties = tiesOf(entries, pid);
              const pic = portrait(pid, p);
              return (
                <li key={pid}>
                  <button type="button" className="people-mini" onClick={() => onOpen(pid)}>
                    {pic ? <img src={pic} alt="" /> : <span className="people-mini-initial" aria-hidden>{p.name.slice(0, 1).toUpperCase()}</span>}
                    <span>
                      <strong>{p.name}</strong>
                      {role(pid, p) && <span className="muted small"> · {role(pid, p)}</span>}
                      {ties.length > 0 && <span className="small people-ties">Tied to {ties.map(([, t]) => t.name).join(", ")}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
            {!c.members.length && <li className="muted small">No members yet.</li>}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BoardRep({ gameId, factionId }: { gameId: string; factionId: string }) {
  const rep = useReputation(gameId, factionId);
  return rep ? <RepMeter rep={rep} /> : null;
}

/** The character template a person fights as, from their GM half. */
export function usePersonNpc(gameId: string, id: string | undefined, isPerson: boolean): string | undefined {
  const half = useGmHalf(gameId, isPerson ? id : undefined);
  return half.data.profile?.npc;
}

/**
 * The card of a person or faction a player added to the shared party notes: they write it
 * directly, since it has no hidden profile behind it. Everyone in the party reads it.
 */
export function PartyCardEditor({
  gameId,
  id,
  entry,
  entries,
  player,
  setStatus,
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  player: string;
  setStatus: (s: string) => void;
}) {
  const [card, setCard] = useState<PublicCard>(entry.card ?? {});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<PublicCard | null>(null);
  useEffect(() => {
    if (!pending.current) setCard(entry.card ?? {});
  }, [JSON.stringify(entry.card)]); // eslint-disable-line react-hooks/exhaustive-deps
  const flush = async () => {
    const c = pending.current;
    pending.current = null;
    if (!c) return;
    try {
      await updateEntry(gameId, id, { card: cleanCard(c) });
      setStatus("Saved");
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  useEffect(() => () => (clearTimeout(timer.current), void flush()), []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof PublicCard, v: string, now = false) => {
    const next = { ...card, [k]: v };
    setCard(next);
    pending.current = next;
    setStatus("Saving…");
    clearTimeout(timer.current);
    if (now) void flush();
    else timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  const factions = Object.entries(entries)
    .filter(([fid, e]) => e.kind === "faction" && fid !== id)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  if (entry.kind === "faction")
    return (
      <section className="people-panel" aria-label="Faction details">
        <PictureField gameId={gameId} label="Emblem" url={card.emblem} onUrl={(u) => set("emblem", u, true)} setStatus={setStatus} player={player} />
        <p className="muted small">Everyone in the game sees this faction. Write what the party knows about it below.</p>
      </section>
    );
  return (
    <section className="people-panel" aria-label="Person details">
      <PictureField gameId={gameId} label="Portrait" url={card.portrait} onUrl={(u) => set("portrait", u, true)} setStatus={setStatus} player={player} />
      <div className="people-fields">
        <label>
          <span className="muted small">Role</span>
          <input value={card.role ?? ""} maxLength={PROFILE_TEXT_MAX} placeholder="Fixer, workshop owner…" onChange={(e) => set("role", e.target.value)} />
        </label>
        <label>
          <span className="muted small">Faction</span>
          <select value={card.faction ?? ""} onChange={(e) => set("faction", e.target.value, true)}>
            <option value="">None</option>
            {factions.map(([fid, f]) => (
              <option key={fid} value={fid}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Location</span>
          <input value={card.location ?? ""} maxLength={PROFILE_TEXT_MAX} placeholder="Where they're found" onChange={(e) => set("location", e.target.value)} />
        </label>
        <label>
          <span className="muted small">Where you met</span>
          <input value={card.met ?? ""} maxLength={PROFILE_TEXT_MAX} placeholder="Session 3, at the noodle shop" onChange={(e) => set("met", e.target.value)} />
        </label>
      </div>
    </section>
  );
}
