// Quests and clues: the GM's tracker for the story. A quest has a status (rumored, active, done,
// failed), a giver from the library's people, objectives as a checklist, clues the GM reveals one at
// a time, and a reward that pays out once, through the same code as popup rewards (shared/rewards.ts).
//
// Like people (shared/people.ts), a quest has two halves. The whole quest, with hidden objectives,
// unrevealed clues, the reward's details and the GM's notes, lives in games/{gameId}/questsGm/{id},
// which only the GM reads. Players read games/{gameId}/quests/{id}: `publicQuest`, only what the GM
// shows, and only while "Players can see the quest log" is on and the quest is shared with them
// (firestore.rules). The GM writes both halves in one batch.
import { ActionError } from "./core.ts";
import type { EngineContext } from "./combat.ts";
import { newId } from "./id.ts";
import { lootPopup, lootSummary } from "./loot.ts";
import { addPopup, sendPopup } from "./popups.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "./rewards.ts";
import type { LibraryVisibility } from "./library.ts";
import type { PopupDeal, TableAction, TableState } from "./types.ts";

export type QuestStatus = "rumored" | "active" | "done" | "failed";

export const QUEST_STATUSES: { key: QuestStatus; label: string; icon: string }[] = [
  { key: "rumored", label: "Rumored", icon: "💬" },
  { key: "active", label: "Active", icon: "🧭" },
  { key: "done", label: "Done", icon: "✅" },
  { key: "failed", label: "Failed", icon: "✖" },
];

export interface Objective {
  id: string;
  text: string;
  done: boolean;
  /** Players don't see it (yet): a secret goal, or one the party hasn't learned of. */
  hidden?: boolean;
  /** What finishing this objective pays, once, when the GM ticks it done on the GM screen. */
  reward?: QuestReward;
  /**
   * A handout for finishing it: a Campaign library entry (a letter, a map, a person) shown to the
   * players as a popup and shared with them, when the GM ticks it done on the GM screen.
   */
  handout?: string;
  /** When its reward was paid; it never pays twice, even if it's unticked and ticked again. */
  paidAt?: number;
}

/** Whether ticking an objective done has something to hand out that hasn't gone yet. */
export function objectivePays(o: Pick<Objective, "reward" | "handout" | "paidAt">): boolean {
  return !o.paidAt && !!(o.reward || o.handout);
}

export interface Clue {
  id: string;
  text?: string;
  /** An uploaded picture: a photo, a letter, a map scrap. */
  image?: string;
  /** Players see it once the GM reveals it. */
  revealed: boolean;
}

/** One more item a quest's reward holds, beyond the first. */
export interface RewardItem {
  itemId: string;
  itemName: string;
  count: number;
}

/**
 * What finishing the quest pays: items from the item library and/or Ahn. Paid to each player, or
 * as one loot pile the party splits (shared/loot.ts), as the GM picks when paying it.
 */
export interface QuestReward {
  itemId?: string;
  itemName?: string;
  count?: number;
  ahn?: number;
  /** More items, beyond the first. */
  more?: RewardItem[];
}

/** Items a reward holds beyond the first. */
export const MAX_MORE_ITEMS = 9;

/** One line of a quest's history: "Became active", "New clue", "Reward paid". */
export interface QuestLogLine {
  at: number;
  text: string;
  /** Only the GM sees it (a hidden objective ticked off). */
  gmOnly?: boolean;
}

/** The whole quest, as the GM keeps it: games/{gameId}/questsGm/{id}. */
export interface Quest {
  title: string;
  status: QuestStatus;
  /** The person (a library entry) who gave it. */
  giver?: string;
  /** What it's about, in the library's Markdown. */
  body: string;
  visibility: LibraryVisibility;
  sharedWith: string[];
  objectives: Objective[];
  clues: Clue[];
  reward?: QuestReward;
  /** When the reward was paid out; it never pays twice. */
  paidAt?: number;
  notes?: string;
  log: QuestLogLine[];
  createdAt: number;
  updatedAt: number;
}

/** What players read: games/{gameId}/quests/{id}. */
export interface PublicQuest {
  title: string;
  status: QuestStatus;
  giver?: string;
  body: string;
  visibility: LibraryVisibility;
  sharedWith: string[];
  objectives: { id: string; text: string; done: boolean; reward?: string; paid?: boolean }[];
  clues: { id: string; text?: string; image?: string }[];
  /** The reward in words, e.g. "2 Bandage and 50 Ahn". */
  reward?: string;
  paid?: boolean;
  log: { at: number; text: string }[];
  createdAt: number;
  updatedAt: number;
}

export const QUEST_TITLE_MAX = 80;
export const QUEST_BODY_MAX = 20_000;
export const OBJECTIVE_MAX = 200;
export const CLUE_TEXT_MAX = 2_000;
export const MAX_OBJECTIVES = 30;
export const MAX_CLUES = 40;
export const MAX_QUEST_LOG = 50;
export const MAX_SHARED_WITH = 50;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const line = (v: unknown, max: number) => str(v, max * 2).replace(/\s+/g, " ").trim().slice(0, max);
const url = (v: unknown) => (typeof v === "string" && /^https?:\/\/\S+$/.test(v) && v.length <= 2048 ? v : "");
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : "");
const whole = (n: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(n) || 0)));

export function newQuest(now: number, title = ""): Quest {
  return { title: line(title, QUEST_TITLE_MAX) || "New quest", status: "rumored", body: "", visibility: "gm", sharedWith: [], objectives: [], clues: [], log: [], createdAt: now, updatedAt: now };
}

export function newObjective(text = ""): Objective {
  return { id: newId(), text: line(text, OBJECTIVE_MAX), done: false };
}

export function newClue(text = "", image = ""): Clue {
  return { id: newId(), ...(text ? { text: str(text, CLUE_TEXT_MAX) } : {}), ...(url(image) ? { image: url(image) } : {}), revealed: false };
}

export function cleanReward(raw: unknown): QuestReward | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: QuestReward = {};
  if (id(r.itemId)) Object.assign(out, { itemId: id(r.itemId), itemName: line(r.itemName, 60) || "Item", count: whole(r.count ?? 1, 1, MAX_DEAL_COUNT) });
  const ahn = whole(r.ahn, 0, MAX_AHN);
  if (ahn) out.ahn = ahn;
  const more = (Array.isArray(r.more) ? r.more : [])
    .map((m: Record<string, unknown>) => ({ itemId: id(m?.itemId), itemName: line(m?.itemName, 60) || "Item", count: whole(m?.count ?? 1, 1, MAX_DEAL_COUNT) }))
    .filter((m) => m.itemId)
    .slice(0, MAX_MORE_ITEMS);
  // The first item leads: extra items only ever follow one.
  if (more.length && !out.itemId) Object.assign(out, more.shift());
  if (more.length) out.more = more;
  return out.itemId || out.ahn ? out : undefined;
}

/** Every item a reward holds, the first one included. */
export function rewardItems(r: QuestReward | undefined): RewardItem[] {
  if (!r?.itemId) return [];
  return [{ itemId: r.itemId, itemName: r.itemName || "Item", count: r.count ?? 1 }, ...(r.more ?? [])];
}

/** A saved quest, made whole and within its limits. */
export function cleanQuest(raw: unknown, now = 0): Quest {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const status = QUEST_STATUSES.some((s) => s.key === r.status) ? (r.status as QuestStatus) : "rumored";
  const visibility: LibraryVisibility = r.visibility === "all" || r.visibility === "some" ? r.visibility : "gm";
  const who = [...new Set((Array.isArray(r.sharedWith) ? r.sharedWith : []).filter((u): u is string => typeof u === "string" && !!u))].slice(0, MAX_SHARED_WITH);
  const objectives = (Array.isArray(r.objectives) ? r.objectives : [])
    .map((o: Record<string, unknown>) => {
      const reward = cleanReward(o?.reward);
      return {
        id: id(o?.id) || newId(),
        text: line(o?.text, OBJECTIVE_MAX),
        done: o?.done === true,
        ...(o?.hidden === true ? { hidden: true } : {}),
        ...(reward ? { reward } : {}),
        ...(id(o?.handout) ? { handout: id(o?.handout) } : {}),
        ...(typeof o?.paidAt === "number" && o.paidAt > 0 ? { paidAt: o.paidAt } : {}),
      };
    })
    .filter((o) => o.text)
    .slice(0, MAX_OBJECTIVES);
  const clues = (Array.isArray(r.clues) ? r.clues : [])
    .map((c: Record<string, unknown>) => ({
      id: id(c?.id) || newId(),
      ...(str(c?.text, CLUE_TEXT_MAX).trim() ? { text: str(c?.text, CLUE_TEXT_MAX) } : {}),
      ...(url(c?.image) ? { image: url(c?.image) } : {}),
      revealed: c?.revealed === true,
    }))
    .filter((c) => c.text || c.image)
    .slice(0, MAX_CLUES);
  const reward = cleanReward(r.reward);
  const log = (Array.isArray(r.log) ? r.log : [])
    .map((l: Record<string, unknown>) => ({ at: Number(l?.at) || 0, text: line(l?.text, 200), ...(l?.gmOnly === true ? { gmOnly: true } : {}) }))
    .filter((l) => l.text)
    .slice(-MAX_QUEST_LOG);
  return {
    title: line(r.title, QUEST_TITLE_MAX) || "New quest",
    status,
    ...(id(r.giver) ? { giver: id(r.giver) } : {}),
    body: str(r.body, QUEST_BODY_MAX),
    visibility: visibility === "some" && !who.length ? "gm" : visibility,
    sharedWith: visibility === "some" ? who : [],
    objectives,
    clues,
    ...(reward ? { reward } : {}),
    ...(typeof r.paidAt === "number" && r.paidAt > 0 ? { paidAt: r.paidAt } : {}),
    notes: str(r.notes, QUEST_BODY_MAX),
    log,
    createdAt: Number(r.createdAt) || now,
    updatedAt: Number(r.updatedAt) || now,
  };
}

/** The reward in words: "2 Bandage and 50 Ahn". */
export function rewardSummary(r: QuestReward | undefined): string {
  return r ? lootSummary(rewardItems(r), r.ahn) : "";
}

/**
 * What players may read about a quest: objectives that aren't hidden, revealed clues, the reward in
 * words, and the history lines that aren't the GM's alone. Never the GM's notes or what's hidden.
 */
export function publicQuest(q: Quest): PublicQuest {
  const c = cleanQuest(q);
  return {
    title: c.title,
    status: c.status,
    ...(c.giver ? { giver: c.giver } : {}),
    body: c.body,
    visibility: c.visibility,
    sharedWith: c.sharedWith,
    objectives: c.objectives
      .filter((o) => !o.hidden)
      .map((o) => ({ id: o.id, text: o.text, done: o.done, ...(o.reward ? { reward: rewardSummary(o.reward) } : {}), ...(o.paidAt ? { paid: true } : {}) })),
    clues: c.clues.filter((cl) => cl.revealed).map((cl) => ({ id: cl.id, ...(cl.text ? { text: cl.text } : {}), ...(cl.image ? { image: cl.image } : {}) })),
    ...(c.reward ? { reward: rewardSummary(c.reward) } : {}),
    ...(c.paidAt ? { paid: true } : {}),
    log: c.log.filter((l) => !l.gmOnly).map((l) => ({ at: l.at, text: l.text })),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

const STATUS_LINE: Record<QuestStatus, string> = { rumored: "Back to a rumor", active: "The party took it on", done: "Quest done", failed: "Quest failed" };

/**
 * The history lines a change makes: a new status, objectives done or undone, clues revealed. What
 * players can't see (a hidden objective, an unrevealed clue) is logged for the GM alone.
 */
export function questChanges(before: Quest, after: Quest, now: number): QuestLogLine[] {
  const out: QuestLogLine[] = [];
  if (before.status !== after.status) out.push({ at: now, text: STATUS_LINE[after.status] });
  const was = new Map(before.objectives.map((o) => [o.id, o]));
  for (const o of after.objectives) {
    const b = was.get(o.id);
    if (b && b.done !== o.done) out.push({ at: now, text: `${o.done ? "Done" : "Not done after all"}: ${o.text}`, ...(o.hidden ? { gmOnly: true } : {}) });
    if (b?.hidden && !o.hidden) out.push({ at: now, text: `New objective: ${o.text}` });
    if (b && !b.paidAt && o.paidAt) out.push({ at: now, text: `Handed out for "${o.text}": ${[rewardSummary(o.reward), o.handout ? "a handout" : ""].filter(Boolean).join(" and ")}`, ...(o.hidden ? { gmOnly: true } : {}) });
  }
  const clueWas = new Map(before.clues.map((c) => [c.id, c]));
  for (const c of after.clues) if (clueWas.get(c.id) && !clueWas.get(c.id)!.revealed && c.revealed) out.push({ at: now, text: `New clue${c.text ? `: ${c.text.replace(/\s+/g, " ").slice(0, 80)}` : ""}` });
  return out;
}

/** The quest after a change, with its history lines added and the time it changed. */
export function withChange(before: Quest, patch: Partial<Quest>, now: number): Quest {
  const after = cleanQuest({ ...before, ...patch, updatedAt: now }, now);
  after.log = [...after.log, ...questChanges(before, after, now)].slice(-MAX_QUEST_LOG);
  return after;
}

/** Why the reward can't be paid now, or "" if it can: the quest is done, has a reward, and hasn't paid. */
export function payProblem(q: Pick<Quest, "status" | "reward" | "paidAt">): string {
  if (!q.reward) return "This quest has no reward.";
  if (q.paidAt) return "The reward has already been paid.";
  if (q.status !== "done") return "Mark the quest done first.";
  return "";
}

/** The popup deal that pays a quest's reward, right away, to each player it's for. */
export function rewardDeal(r: QuestReward): PopupDeal {
  return { kind: "reward", when: "now", ...(r.itemId ? { itemId: r.itemId, itemName: r.itemName, count: r.count ?? 1 } : {}), ...(r.ahn ? { ahn: r.ahn } : {}) };
}

/** Who a reward goes to, in words: "the party" or "Ann and Bo". */
export function recipientsLabel(to: string[] | undefined, name: (uid: string) => string): string {
  if (!to?.length) return "every player";
  const names = to.map(name);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
}

/**
 * The host pays a quest's reward: a popup tells the players and hands it out, the way popup rewards
 * do (shared/rewards.ts). The table remembers each quest it paid, so the same quest never pays twice,
 * whoever asks and however often.
 */
export function payQuest(table: TableState, action: Extract<TableAction, { type: "payQuest" }>, ctx?: EngineContext) {
  const questId = id(action.questId);
  if (!questId) throw new ActionError("That quest is gone.");
  // An objective's reward is kept apart from the quest's own: "questId/objectiveId".
  const objectiveId = action.objectiveId === undefined ? "" : id(action.objectiveId);
  if (action.objectiveId !== undefined && !objectiveId) throw new ActionError("That objective is gone.");
  const key = objectiveId ? `${questId}/${objectiveId}` : questId;
  if (table.questsPaid?.[key]) throw new ActionError(objectiveId ? "That objective's reward has already been paid." : "That quest's reward has already been paid.");
  const reward = cleanReward(action.reward);
  if (!reward) throw new ActionError("This quest has no reward.");
  const quest = line(action.title, QUEST_TITLE_MAX) || "Quest";
  const objective = objectiveId ? line(action.objective, OBJECTIVE_MAX) || "Objective" : "";
  const title = objective ? `${quest}: ${objective}` : quest;
  const heading = objective ? "Objective done" : "Quest complete";
  const popupId = objectiveId ? `quest-${questId}-obj-${objectiveId}` : `quest-${questId}`;
  const to = action.to?.length ? { to: action.to } : {};
  let popup;
  if (action.pile) {
    // One pile for the party to split.
    popup = addPopup(
      table,
      lootPopup({ id: popupId, title: `${heading}: ${title}`, text: `Your reward, to share: ${rewardSummary(reward)}. Take what you want.`, items: rewardItems(reward), ahn: reward.ahn, ...to }, ctx),
    );
  } else {
    // The whole reward for each player: the first item and the Ahn in one popup, any more items in their own.
    const first = { ...reward, more: undefined };
    popup = sendPopup(table, { type: "sendPopup", id: popupId, title: `${heading}: ${title}`, text: `Your reward: ${rewardSummary(reward)}.`, deal: rewardDeal(first), ...to }, ctx);
    (reward.more ?? []).forEach((m, i) =>
      sendPopup(table, { type: "sendPopup", id: `${popupId}-${i + 1}`, title: `${heading}: ${title}`, deal: { kind: "reward", when: "now", itemId: m.itemId, itemName: m.itemName, count: m.count }, ...to }, ctx),
    );
  }
  table.questsPaid = { ...table.questsPaid, [key]: popup.sentAt };
  return popup;
}

/** Quests in the order a log reads best: active, then rumored, then done, then failed; newest first. */
export function sortQuests<T extends { status: QuestStatus; updatedAt: number; title: string }>(list: [string, T][]): [string, T][] {
  const rank: Record<QuestStatus, number> = { active: 0, rumored: 1, done: 2, failed: 3 };
  return [...list].sort(([, a], [, b]) => rank[a.status] - rank[b.status] || b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
}

/** Objectives done out of those shown: "2 of 3". */
export function progressLabel(objectives: { done: boolean }[]): string {
  return objectives.length ? `${objectives.filter((o) => o.done).length} of ${objectives.length}` : "";
}
