import { questNews } from "../../../shared/discord.ts";
import { postToDiscord } from "../../discord.ts";
import { Eye, EyeOff, Gift, ScrollText, Square, SquareCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { collection, doc, onSnapshot, query, where, writeBatch } from "firebase/firestore";
import type { ItemTemplate } from "../../../shared/character.ts";
import { newId } from "../../../shared/id.ts";
import type { LibraryEntry } from "../../../shared/library.ts";
import {
  CLUE_TEXT_MAX,
  cleanQuest,
  MAX_CLUES,
  MAX_OBJECTIVES,
  newClue,
  newObjective,
  newQuest,
  type Objective,
  objectivePays,
  OBJECTIVE_MAX,
  payProblem,
  progressLabel,
  type PublicQuest,
  publicQuest,
  QUEST_BODY_MAX,
  recipientsLabel,
  MAX_MORE_ITEMS,
  QUEST_STATUSES,
  QUEST_TITLE_MAX,
  type Quest,
  type QuestReward,
  type QuestStatus,
  rewardSummary,
  sortQuests,
  withChange,
} from "../../../shared/quests.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "../../../shared/rewards.ts";
import type { GameDoc, TableAction } from "../../../shared/types.ts";
import { useCollection, useDoc } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { uploadImage } from "../ImageUpload.tsx";
import { type Entries, type PlayerName, SharingPicker, useGmLibrary } from "../library/LibraryParts.tsx";
import { Markdown } from "../library/Markdown.tsx";
import { RewardTargets } from "../rewards/RewardTargets.tsx";
import { ObjectiveRewardFields, objectiveRewardLabel, payObjective } from "./ObjectiveReward.tsx";
import { useLibraryCollection } from "../../hiddenLibrary.ts";

const gmDoc = (gameId: string, id: string) => doc(db, "games", gameId, "questsGm", id);
const pubDoc = (gameId: string, id: string) => doc(db, "games", gameId, "quests", id);

/** Every quest, whole, for the GM. */
export function useGmQuests(gameId: string | null): Record<string, Quest> | undefined {
  const raw = useCollection<Quest>(gameId ? `games/${gameId}/questsGm` : null);
  if (!raw) return undefined;
  return Object.fromEntries(Object.entries(raw).map(([id, q]) => [id, cleanQuest(q)]));
}

/**
 * The quests a player can read: shared with everyone, or with them by name. Two queries, because the
 * security rules only let a player ask for those (firestore.rules). An error once refused (setting off).
 */
export function usePlayerQuests(gameId: string, uid: string | undefined, on: boolean): { quests?: Record<string, PublicQuest>; error?: string } {
  const [all, setAll] = useState<Record<string, PublicQuest>>();
  const [mine, setMine] = useState<Record<string, PublicQuest>>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    setAll(undefined);
    setMine(undefined);
    setError(undefined);
    if (!gameId || !uid || !on) return;
    const col = collection(db, "games", gameId, "quests");
    const listen = (q: ReturnType<typeof query>, set: (e: Record<string, PublicQuest>) => void) =>
      onSnapshot(
        q,
        (snap) => set(Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as PublicQuest]))),
        (err) => setError(friendlyError(err)),
      );
    const a = listen(query(col, where("visibility", "==", "all")), setAll);
    const b = listen(query(col, where("sharedWith", "array-contains", uid)), setMine);
    return () => (a(), b());
  }, [gameId, uid, on]);
  return { quests: all && mine ? { ...all, ...mine } : undefined, error };
}

/** Saves the whole quest for the GM and, in the same batch, what players may read of it. */
export async function saveQuest(gameId: string, id: string, quest: Quest) {
  const q = cleanQuest(quest);
  const batch = writeBatch(db);
  batch.set(gmDoc(gameId, id), q);
  batch.set(pubDoc(gameId, id), publicQuest(q));
  await batch.commit();
}

export async function createQuest(gameId: string): Promise<string> {
  const id = newId();
  await saveQuest(gameId, id, newQuest(Date.now()));
  return id;
}

async function deleteQuest(gameId: string, id: string) {
  const batch = writeBatch(db);
  batch.delete(gmDoc(gameId, id));
  batch.delete(pubDoc(gameId, id));
  await batch.commit();
}

const statusOf = (s: QuestStatus) => QUEST_STATUSES.find((x) => x.key === s)!;

export function StatusBadge({ status }: { status: QuestStatus }) {
  const s = statusOf(status);
  return (
    <span className={`quest-status ${status}`}>
      <span aria-hidden>{s.icon}</span> {s.label}
    </span>
  );
}

/** The quests in a list, active first. */
export function QuestList({
  quests,
  selected,
  onSelect,
}: {
  quests: Record<string, { title: string; status: QuestStatus; updatedAt: number; objectives: { done: boolean; hidden?: boolean }[] }>;
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const list = sortQuests(Object.entries(quests));
  if (!list.length) return <p className="muted small">No quests yet.</p>;
  return (
    <ul className="plain lib-tree">
      {list.map(([id, q]) => (
        <li key={id}>
          <div className={"lib-row" + (selected === id ? " on" : "")}>
            <button type="button" className="lib-row-name quest-row" aria-current={selected === id ? "true" : undefined} onClick={() => onSelect(id)}>
              <span>{q.title}</span>
              <span className="quest-row-meta">
                <StatusBadge status={q.status} />
                {progressLabel(q.objectives) && <span className="muted small">{progressLabel(q.objectives)}</span>}
              </span>
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

const SAVE_DELAY_MS = 600;

/** A quest being changed: saves typing after a pause, and clicks right away, with history lines. */
function useQuestDraft(gameId: string, id: string, saved: Quest) {
  // Only for its Discord setting: the same listener the page already has, so no extra reads.
  const game = useDoc<GameDoc>(`games/${gameId}`).data;
  const [quest, setQuest] = useState(saved);
  const [status, setStatus] = useState("");
  const latest = useRef(saved);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  useEffect(() => {
    if (dirty.current) return;
    latest.current = saved;
    setQuest(saved);
  }, [id, JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps
  const flush = async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    try {
      await saveQuest(gameId, id, latest.current);
      setStatus("Saved");
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  useEffect(() => () => void flush(), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (patch: Partial<Quest>, now = true) => {
    const next = withChange(latest.current, patch, Date.now());
    for (const post of questNews(latest.current, next)) void postToDiscord(gameId, game, post);
    latest.current = next;
    setQuest(next);
    dirty.current = true;
    setStatus("Saving…");
    clearTimeout(timer.current);
    if (now) void flush();
    else timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  return { quest, change, status, setStatus };
}

function StatusPicker({ value, onPick }: { value: QuestStatus; onPick: (s: QuestStatus) => void }) {
  return (
    <div className="row wrap" role="radiogroup" aria-label="Status">
      {QUEST_STATUSES.map((s) => (
        <button key={s.key} type="button" role="radio" aria-checked={value === s.key} className={"chip" + (value === s.key ? " active" : "")} onClick={() => onPick(s.key)}>
          {s.icon} {s.label}
        </button>
      ))}
    </div>
  );
}

/** The GM's editor for one quest, on the library page. */
export function QuestEditor({
  gameId,
  id,
  saved,
  entries,
  players,
  onDeleted,
  onOpenEntry,
  onPay,
}: {
  gameId: string;
  id: string;
  saved: Quest;
  entries: Entries;
  players: PlayerName[];
  onDeleted: () => void;
  /** Opens a library entry a [[link]] names. */
  onOpenEntry?: (id: string) => void;
  /** On the GM screen: hands out an objective's reward and handout as it's ticked done. True if they went out. */
  onPay?: (o: Objective) => boolean;
}) {
  const [rewardOpen, setRewardOpen] = useState<string>();
  const { quest, change, status, setStatus } = useQuestDraft(gameId, id, saved);
  const items = useLibraryCollection<ItemTemplate>(gameId, "items", true);
  const [mode, setMode] = useState<"write" | "read">(quest.body ? "read" : "write");
  const [clueText, setClueText] = useState("");
  const [uploading, setUploading] = useState(false);
  const people = Object.entries(entries)
    .filter(([, e]) => e.kind === "person")
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const setObjective = (oid: string, patch: Partial<Quest["objectives"][number]>, now = true) =>
    change({ objectives: quest.objectives.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }, now);
  const setClue = (cid: string, patch: Partial<Quest["clues"][number]>, now = true) => change({ clues: quest.clues.map((c) => (c.id === cid ? { ...c, ...patch } : c)) }, now);
  const setReward = (patch: Partial<QuestReward>) => {
    const next = { ...quest.reward, ...patch };
    change({ reward: next.itemId || next.ahn ? next : undefined }, false);
  };
  const addCluePicture = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(`games/${gameId}/assets/library`, file, "popup");
      change({ clues: [...quest.clues, newClue(clueText, url)] });
      setClueText("");
    } catch (err) {
      setStatus(friendlyError(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <article className="lib-editor quest-editor">
      <header className="lib-editor-head">
        <span aria-hidden className="lib-kind-icon">
          <ScrollText aria-hidden="true" />
        </span>
        <input className="lib-name" aria-label="Quest title" value={quest.title} maxLength={QUEST_TITLE_MAX} onChange={(e) => change({ title: e.target.value }, false)} />
        <span className={"save-state" + (status === "Saved" ? " saved" : "")} role="status">
          {status}
        </span>
      </header>
      <div className="row wrap lib-meta">
        <StatusPicker value={quest.status} onPick={(s) => change({ status: s })} />
        <label className="row">
          <span className="muted small">Given by</span>
          <select value={quest.giver ?? ""} onChange={(e) => change({ giver: e.target.value || undefined })}>
            <option value="">Nobody</option>
            {people.map(([pid, p]) => (
              <option key={pid} value={pid}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <span className="grow" />
        <DeleteQuest
          onConfirm={async () => {
            try {
              await deleteQuest(gameId, id);
              onDeleted();
            } catch (err) {
              setStatus(friendlyError(err));
            }
          }}
        />
      </div>
      <SharingPicker
        entry={{ visibility: quest.visibility, sharedWith: quest.sharedWith } as LibraryEntry}
        players={players}
        onChange={(s) => change({ visibility: s.visibility, sharedWith: s.sharedWith })}
      />

      <section className="quest-section">
        <div className="row wrap lib-doc-tabs" role="tablist">
          <h3>Description</h3>
          <button type="button" role="tab" aria-selected={mode === "write"} className={"chip" + (mode === "write" ? " active" : "")} onClick={() => setMode("write")}>
            Write
          </button>
          <button type="button" role="tab" aria-selected={mode === "read"} className={"chip" + (mode === "read" ? " active" : "")} onClick={() => setMode("read")}>
            Read
          </button>
        </div>
        {mode === "write" ? (
          <textarea
            className="lib-body quest-body"
            aria-label="Description"
            value={quest.body}
            maxLength={QUEST_BODY_MAX}
            placeholder="What the job is, who wants it done, and why. [[Links]] to people and places work here."
            onChange={(e) => change({ body: e.target.value }, false)}
          />
        ) : (
          <Markdown body={quest.body} entries={entries} onOpen={onOpenEntry} markMissing />
        )}
      </section>

      <section className="quest-section">
        <h3>
          Objectives <span className="muted small">{progressLabel(quest.objectives)}</span>
        </h3>
        <ul className="plain quest-objectives">
          {quest.objectives.map((o) => (
            <li key={o.id} className={"quest-objective-wrap" + (o.hidden ? " hidden-part" : "")}>
              <div className="row quest-objective">
                <input
                  type="checkbox"
                  aria-label={`Done: ${o.text}`}
                  checked={o.done}
                  onChange={(e) => {
                    const done = e.target.checked;
                    setObjective(o.id, { done, ...(done && onPay && objectivePays(o) && onPay(o) ? { paidAt: Date.now() } : {}) });
                  }}
                />
                <input className="grow" value={o.text} maxLength={OBJECTIVE_MAX} aria-label="Objective" onChange={(e) => setObjective(o.id, { text: e.target.value }, false)} />
                <button
                  type="button"
                  className={"chip" + (o.reward || o.handout ? " active" : "")}
                  aria-expanded={rewardOpen === o.id}
                  title="What finishing this objective hands out"
                  onClick={() => setRewardOpen(rewardOpen === o.id ? undefined : o.id)}
                >
                  <Gift aria-hidden="true" /> Reward
                </button>
                <button type="button" className="chip" title={o.hidden ? "Players can't see this objective" : "Players see this objective"} onClick={() => setObjective(o.id, { hidden: !o.hidden })}>
                  {o.hidden ? <><EyeOff aria-hidden="true" /> Hidden</> : <><Eye aria-hidden="true" /> Shown</>}
                </button>
                <button type="button" className="icon" aria-label={`Remove ${o.text}`} onClick={() => change({ objectives: quest.objectives.filter((x) => x.id !== o.id) })}>
                  <X aria-hidden="true" />
                </button>
              </div>
              {rewardOpen === o.id && (
                <div className="objective-reward-box">
                  <ObjectiveRewardFields objective={o} items={items} entries={entries} onChange={(patch) => setObjective(o.id, patch, false)} />
                  <p className="muted small">
                    {o.paidAt
                      ? `Handed out: ${objectiveRewardLabel(o, entries)}.`
                      : "Handed out once, when you tick it done on the GM screen, to the players and in the way picked in the Quests menu. A handout is shown as a popup and shared in their Library."}
                  </p>
                </div>
              )}
              {rewardOpen !== o.id && (o.reward || o.handout) && (
                <p className="muted small objective-reward-line">
                  {o.paidAt ? "Handed out" : "Reward"}: {objectiveRewardLabel(o, entries)}
                </p>
              )}
            </li>
          ))}
        </ul>
        {quest.objectives.length < MAX_OBJECTIVES && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              const input = (e.currentTarget.elements.namedItem("objective") as HTMLInputElement) ?? null;
              const text = input?.value.trim();
              if (!text) return;
              change({ objectives: [...quest.objectives, newObjective(text)] });
              input.value = "";
            }}
          >
            <input name="objective" className="grow" maxLength={OBJECTIVE_MAX} placeholder="Add an objective, e.g. Find out who bought the prototype" />
            <button type="submit">Add</button>
          </form>
        )}
      </section>

      <section className="quest-section">
        <h3>Clues</h3>
        <p className="muted small">Players see a clue once you reveal it. From the Quests menu on the GM screen you can reveal one and show it as a popup.</p>
        <ul className="plain quest-clues">
          {quest.clues.map((c) => (
            <li key={c.id} className={"quest-clue" + (c.revealed ? "" : " hidden-part")}>
              {c.image && <img src={c.image} alt="" />}
              <textarea value={c.text ?? ""} maxLength={CLUE_TEXT_MAX} rows={2} aria-label="Clue" onChange={(e) => setClue(c.id, { text: e.target.value }, false)} />
              <div className="row">
                <button type="button" className={"chip" + (c.revealed ? " active" : "")} onClick={() => setClue(c.id, { revealed: !c.revealed })}>
                  {c.revealed ? <><Eye aria-hidden="true" /> Revealed</> : <><EyeOff aria-hidden="true" /> Hidden</>}
                </button>
                <button type="button" className="icon" aria-label="Remove clue" onClick={() => change({ clues: quest.clues.filter((x) => x.id !== c.id) })}>
                  <X aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
        {quest.clues.length < MAX_CLUES && (
          <div className="quest-add-clue">
            <textarea value={clueText} maxLength={CLUE_TEXT_MAX} rows={2} placeholder="A new clue, hidden until you reveal it" onChange={(e) => setClueText(e.target.value)} />
            <div className="row wrap">
              <button
                type="button"
                disabled={!clueText.trim()}
                onClick={() => {
                  change({ clues: [...quest.clues, newClue(clueText)] });
                  setClueText("");
                }}
              >
                Add clue
              </button>
              <label className={"button-like" + (uploading ? " disabled" : "")}>
                {uploading ? "Uploading…" : "Add a picture clue"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  hidden
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void addCluePicture(f);
                  }}
                />
              </label>
            </div>
          </div>
        )}
      </section>

      <section className="quest-section">
        <h3>Reward</h3>
        <div className="row wrap quest-reward">
          <label className="row">
            <span className="muted small">Item</span>
            <select
              value={quest.reward?.itemId ?? ""}
              onChange={(e) => {
                const t = items?.[e.target.value];
                setReward(e.target.value ? { itemId: e.target.value, itemName: t?.name || "Item", count: quest.reward?.count ?? 1 } : { itemId: undefined, itemName: undefined, count: undefined });
              }}
            >
              <option value="">No item</option>
              {Object.entries(items ?? {})
                .filter(([, t]) => !t.pending)
                .sort(([, a], [, b]) => (a.name ?? "").localeCompare(b.name ?? ""))
                .map(([tid, t]) => (
                  <option key={tid} value={tid}>
                    {t.name || "Unnamed item"}
                  </option>
                ))}
            </select>
          </label>
          {quest.reward?.itemId && (
            <label className="row">
              <span className="muted small">How many</span>
              <input type="number" min={1} max={MAX_DEAL_COUNT} value={quest.reward.count ?? 1} onChange={(e) => setReward({ count: Number(e.target.value) })} />
            </label>
          )}
          <label className="row">
            <span className="muted small">Ahn</span>
            <input type="number" min={0} max={MAX_AHN} value={quest.reward?.ahn ?? 0} onChange={(e) => setReward({ ahn: Number(e.target.value) })} />
          </label>
        </div>
        {quest.reward?.itemId && (
          <ul className="plain quest-more-items">
            {(quest.reward.more ?? []).map((m, i) => (
              <li key={i} className="row wrap">
                <span className="muted small">and</span>
                <span>{m.itemName}</span>
                <label className="row">
                  <span className="muted small">How many</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_DEAL_COUNT}
                    value={m.count}
                    onChange={(e) => setReward({ more: quest.reward!.more!.map((x, j) => (j === i ? { ...x, count: Number(e.target.value) } : x)) })}
                  />
                </label>
                <button type="button" className="icon" aria-label={`Remove ${m.itemName}`} onClick={() => setReward({ more: quest.reward!.more!.filter((_, j) => j !== i) })}>
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
            {(quest.reward.more?.length ?? 0) < MAX_MORE_ITEMS && (
              <li>
                <select
                  aria-label="Add another item"
                  value=""
                  onChange={(e) => {
                    const t = items?.[e.target.value];
                    if (t) setReward({ more: [...(quest.reward?.more ?? []), { itemId: e.target.value, itemName: t.name || "Item", count: 1 }] });
                  }}
                >
                  <option value="">+ Another item</option>
                  {Object.entries(items ?? {})
                    .filter(([, t]) => !t.pending)
                    .sort(([, a], [, b]) => (a.name ?? "").localeCompare(b.name ?? ""))
                    .map(([tid, t]) => (
                      <option key={tid} value={tid}>
                        {t.name || "Unnamed item"}
                      </option>
                    ))}
                </select>
              </li>
            )}
          </ul>
        )}
        <p className="muted small">
          {quest.paidAt
            ? `Paid: ${rewardSummary(quest.reward)} went to the party.`
            : quest.reward
              ? `${rewardSummary(quest.reward)}. Mark the quest done, then pay it once from the Quests menu on the GM screen: to everyone or the players you pick, each getting all of it or splitting it as a loot pile.`
              : "Pick items and/or Ahn to pay when the quest is done."}
        </p>
      </section>

      <section className="quest-section">
        <label className="people-notes">
          <span className="muted small">Your notes (never shown to players)</span>
          <textarea value={quest.notes ?? ""} maxLength={QUEST_BODY_MAX} rows={3} placeholder="What's really going on" onChange={(e) => change({ notes: e.target.value }, false)} />
        </label>
      </section>

      {quest.log.length > 0 && <QuestHistory log={quest.log} gm />}
    </article>
  );
}

function DeleteQuest({ onConfirm }: { onConfirm: () => void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 2500);
    return () => clearTimeout(t);
  }, [sure]);
  return (
    <button type="button" className="danger" onClick={() => (sure ? onConfirm() : setSure(true))}>
      {sure ? "Delete? This can't be undone" : "Delete"}
    </button>
  );
}

function QuestHistory({ log, gm }: { log: { at: number; text: string; gmOnly?: boolean }[]; gm?: boolean }) {
  return (
    <details className="quest-history">
      <summary className="small">History ({log.length})</summary>
      <ol className="plain">
        {[...log].reverse().map((l, i) => (
          <li key={i} className="small">
            <span className="muted">{new Date(l.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span> {l.text}
            {gm && l.gmOnly && <span className="people-hidden"> only you</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** One quest as players read it: status, giver, objectives, revealed clues and the reward. */
export function QuestView({ quest, entries, onOpenEntry }: { quest: PublicQuest; entries?: Entries; onOpenEntry?: (id: string) => void }) {
  const giver = quest.giver ? entries?.[quest.giver] : undefined;
  return (
    <article className="quest-view">
      <header className="quest-view-head">
        <h3>{quest.title}</h3>
        <StatusBadge status={quest.status} />
      </header>
      {giver && (
        <p className="small">
          <span className="muted">Given by </span>
          {onOpenEntry ? (
            <button type="button" className="link" onClick={() => onOpenEntry(quest.giver!)}>
              {giver.name}
            </button>
          ) : (
            giver.name
          )}
        </p>
      )}
      {quest.body && <Markdown body={quest.body} entries={entries} onOpen={onOpenEntry} />}
      {quest.objectives.length > 0 && (
        <ul className="plain quest-checklist">
          {quest.objectives.map((o) => (
            <li key={o.id} className={o.done ? "done" : ""}>
              {o.done ? <SquareCheck aria-hidden="true" /> : <Square aria-hidden="true" />} {o.text}
              {o.reward && <span className="muted small"> · Reward: {o.reward}{o.paid ? " (handed out)" : ""}</span>}
            </li>
          ))}
        </ul>
      )}
      {quest.clues.length > 0 && (
        <div className="quest-clues-view">
          <h4 className="small muted">Clues</h4>
          {quest.clues.map((c) => (
            <div key={c.id} className="quest-clue-card">
              {c.image && <img src={c.image} alt="" />}
              {c.text && <p className="pre">{c.text}</p>}
            </div>
          ))}
        </div>
      )}
      {quest.reward && (
        <p className="small">
          <span className="muted">Reward: </span>
          {quest.reward}
          {quest.paid ? " (paid)" : ""}
        </p>
      )}
      {quest.log.length > 0 && <QuestHistory log={quest.log} />}
    </article>
  );
}

/** A player's quest log: every quest shared with them, active first, each opening in place. */
export function QuestLog({ quests, entries, onOpenEntry }: { quests: Record<string, PublicQuest>; entries?: Entries; onOpenEntry?: (id: string) => void }) {
  const [open, setOpen] = useState<string>();
  const list = sortQuests(Object.entries(quests));
  if (!list.length) return <p className="muted">No quests have been shared with you yet.</p>;
  return (
    <ul className="plain quest-log">
      {list.map(([id, q]) => (
        <li key={id} className="panel">
          {open === id ? (
            <>
              <button type="button" className="link small" onClick={() => setOpen(undefined)}>
                ‹ All quests
              </button>
              <QuestView quest={q} entries={entries} onOpenEntry={onOpenEntry} />
            </>
          ) : (
            <button type="button" className="quest-log-row" onClick={() => setOpen(id)}>
              <strong>{q.title}</strong>
              <span className="quest-row-meta">
                <StatusBadge status={q.status} />
                {progressLabel(q.objectives) && <span className="muted small">{progressLabel(q.objectives)}</span>}
                {q.clues.length > 0 && <span className="muted small">{q.clues.length} clue{q.clues.length === 1 ? "" : "s"}</span>}
              </span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The whole quest editor, inside the GM screen's Quests menu. Reads the library for givers and [[links]]. */
function GmQuestEdit({
  gameId,
  id,
  quest,
  players,
  onDeleted,
  onPay,
}: {
  gameId: string;
  id: string;
  quest: Quest;
  players: PlayerName[];
  onDeleted: () => void;
  onPay: (o: Objective, entries: Entries) => boolean;
}) {
  const entries = useGmLibrary(gameId);
  if (!entries) return <p className="muted small">Loading the library…</p>;
  return <QuestEditor key={id} gameId={gameId} id={id} saved={quest} entries={entries} players={players} onDeleted={onDeleted} onPay={(o) => onPay(o, entries)} />;
}

/**
 * The Quests menu on the GM screen, while the game runs: tick objectives, reveal clues (and show
 * them as popups), change a quest's status, and pay its reward once. Edit opens the whole quest
 * editor right here, and New quest starts one, so the GM never has to leave the table.
 */
export function GmQuestsMenu({ gameId, act, players }: { gameId: string; act: (a: TableAction) => boolean; players: PlayerName[] }) {
  const quests = useGmQuests(gameId);
  const game = useDoc<GameDoc>(`games/${gameId}`).data;
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [payPick, setPayPick] = useState<string[]>();
  const [pile, setPile] = useState(false);
  const libraryHref = (id?: string) => `/library/${gameId}?section=quests${id ? `&quest=${encodeURIComponent(id)}` : ""}`;
  // The library is read only for a quest whose objectives hand something out.
  const shown = selected ? quests?.[selected] : undefined;
  const entries = useGmLibrary(shown?.objectives.some((o) => o.handout) ? gameId : null);
  if (!quests) return <p className="muted">Loading quests…</p>;
  const q = selected ? quests[selected] : undefined;
  const sharedTo = q?.visibility === "some" ? q.sharedWith : undefined;
  const payTo = payPick ?? sharedTo ?? [];
  /** Hands out an objective's reward and handout to the players picked below. */
  const payFor = (quest: Quest, questId: string, o: Objective, lib = entries) => {
    if (o.handout && !lib) {
      setNote("The library is still loading: try again in a moment.");
      return false;
    }
    const ok = payObjective({ gameId, act, questId, quest, objective: o, to: payTo, pile, entries: lib });
    if (ok) setNote(`Handed out for "${o.text}".`);
    return ok;
  };
  const open = (i: string | undefined, edit = false) => (setSelected(i), setEditing(edit), setNote(""), setPayPick(undefined), setPile(false));
  if (!q || !selected) {
    return (
      <div className="lib-menu">
        <div className="row-between">
          <button
            type="button"
            onClick={async () => {
              try {
                open(await createQuest(gameId), true);
              } catch (err) {
                setNote(friendlyError(err));
              }
            }}
          >
            + New quest
          </button>
          <a href={libraryHref()} target="_blank" rel="noreferrer" className="small">
            Open in the library
          </a>
        </div>
        <QuestList quests={Object.fromEntries(Object.entries(quests).filter(([, x]) => x.status !== "failed"))} onSelect={(i) => open(i)} />
        {note && (
          <p className="muted small" role="status">
            {note}
          </p>
        )}
      </div>
    );
  }
  if (editing) {
    return (
      <div className="lib-menu quest-menu">
        <div className="row-between">
          <button type="button" className="link" onClick={() => open(undefined)}>
            ← Quests
          </button>
          <button type="button" className="link small" onClick={() => setEditing(false)}>
            Done editing
          </button>
        </div>
        <GmQuestEdit gameId={gameId} id={selected} quest={q} players={players} onDeleted={() => open(undefined)} onPay={(o, lib) => payFor(q, selected, o, lib)} />
      </div>
    );
  }
  const save = async (patch: Partial<Quest>) => {
    try {
      const next = withChange(q, patch, Date.now());
      await saveQuest(gameId, selected, next);
      for (const post of questNews(q, next)) void postToDiscord(gameId, game, post);
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  const to = sharedTo;
  const problem = payProblem(q);
  const nameOf = (uid: string) => players.find((p) => p.uid === uid)?.name ?? "a player";
  return (
    <div className="lib-menu quest-menu">
      <div className="row-between">
        <button type="button" className="link" onClick={() => setSelected(undefined)}>
          ← Quests
        </button>
        <button type="button" className="link small" onClick={() => setEditing(true)}>
          Edit quest
        </button>
      </div>
      <h3>{q.title}</h3>
      {q.visibility === "gm" && <p className="muted small">Players can't see this quest yet: share it from the library.</p>}
      <StatusPicker value={q.status} onPick={(s) => void save({ status: s })} />
      {q.objectives.length > 0 && (
        <ul className="plain quest-objectives">
          {q.objectives.map((o) => (
            <li key={o.id} className={"row wrap quest-objective" + (o.hidden ? " hidden-part" : "")}>
              <label className="row grow">
                <input
                  type="checkbox"
                  checked={o.done}
                  onChange={(e) => {
                    const done = e.target.checked;
                    // Ticking it done hands out its reward and handout, once.
                    const paid = done && objectivePays(o) && payFor(q, selected, o);
                    void save({ objectives: q.objectives.map((x) => (x.id === o.id ? { ...x, done, ...(paid ? { paidAt: Date.now() } : {}) } : x)) });
                  }}
                />
                <span>
                  {o.text}
                  {(o.reward || o.handout) && (
                    <span className="muted small objective-reward-line">
                      {" "}
                      <Gift aria-hidden="true" /> {objectiveRewardLabel(o, entries)}
                      {o.paidAt ? " (handed out)" : ""}
                    </span>
                  )}
                </span>
              </label>
              {o.done && objectivePays(o) && (
                <button
                  type="button"
                  className="chip"
                  title="It was ticked done away from the GM screen, so it hasn't gone out yet"
                  onClick={() => payFor(q, selected, o) && void save({ objectives: q.objectives.map((x) => (x.id === o.id ? { ...x, paidAt: Date.now() } : x)) })}
                >
                  Hand out
                </button>
              )}
              {o.hidden && (
                <button type="button" className="chip" onClick={() => void save({ objectives: q.objectives.map((x) => (x.id === o.id ? { ...x, hidden: false } : x)) })}>
                  Show to players
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {((q.reward && !q.paidAt) || q.objectives.some(objectivePays)) && (
        <div className="quest-reward-targets">
          <h4 className="small muted">Rewards go to</h4>
          <RewardTargets players={players} to={payTo} setTo={setPayPick} pile={pile} setPile={setPile} />
        </div>
      )}
      {q.clues.length > 0 && (
        <div className="quest-clues-view">
          <h4 className="small muted">Clues</h4>
          {q.clues.map((c) => (
            <div key={c.id} className={"quest-clue-card" + (c.revealed ? "" : " hidden-part")}>
              {c.image && <img src={c.image} alt="" />}
              {c.text && <p className="pre">{c.text}</p>}
              {c.revealed ? (
                <span className="muted small">Revealed</span>
              ) : (
                <div className="row wrap">
                  <button type="button" onClick={() => void save({ clues: q.clues.map((x) => (x.id === c.id ? { ...x, revealed: true } : x)) })}>
                    Reveal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (act({ type: "sendPopup", title: `New clue: ${q.title}`, ...(c.text ? { text: c.text.slice(0, 1000) } : {}), ...(c.image ? { image: c.image } : {}), ...(to ? { to } : {}) }))
                        void save({ clues: q.clues.map((x) => (x.id === c.id ? { ...x, revealed: true } : x)) });
                    }}
                  >
                    Reveal and show as a popup
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {q.reward && (
        <div className="quest-pay">
          <p className="small">
            <span className="muted">Reward: </span>
            {rewardSummary(q.reward)}
            {q.paidAt ? " (paid)" : ""}
          </p>
          {!q.paidAt && (
            <>
              <button
                type="button"
                className="big-button"
                disabled={!!problem}
                title={problem || undefined}
                onClick={() => {
                  const who = recipientsLabel(payTo, nameOf);
                  if (act({ type: "payQuest", questId: selected, title: q.title, reward: q.reward!, ...(payTo.length ? { to: payTo } : {}), ...(pile ? { pile: true } : {}) })) {
                    const what = pile ? `${rewardSummary(q.reward)}, as a loot pile for ${who}` : `${rewardSummary(q.reward)} each, to ${who}`;
                    void save({ paidAt: Date.now(), log: [...q.log, { at: Date.now(), text: `Reward paid: ${what}` }] });
                    setNote(pile ? "Paid. The players get a popup to pick from the pile." : "Paid. Each player gets a popup with their reward.");
                  }
                }}
              >
                {pile ? "Share out the loot" : "Pay the reward"}
              </button>
            </>
          )}
          {problem && !q.paidAt && <p className="muted small">{problem}</p>}
        </div>
      )}
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
