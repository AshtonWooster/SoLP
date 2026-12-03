import type { ItemTemplate } from "../../../shared/character.ts";
import { canPopup, entryPopup, sharingWith, type LibraryEntry } from "../../../shared/library.ts";
import { POPUP_TEXT_MAX } from "../../../shared/popups.ts";
import { type Objective, type Quest, type QuestReward, rewardSummary } from "../../../shared/quests.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "../../../shared/rewards.ts";
import type { TableAction } from "../../../shared/types.ts";
import { type Entries, updateEntry } from "../library/LibraryParts.tsx";

/** An objective's reward and handout, in words: "Bandage and 20 Ahn, and the handout Ledger page". */
export function objectiveRewardLabel(o: Pick<Objective, "reward" | "handout">, entries: Entries | undefined): string {
  const handout = o.handout ? `the handout ${entries?.[o.handout]?.name ?? "(deleted)"}` : "";
  return [rewardSummary(o.reward), handout].filter(Boolean).join(", and ");
}

/** The GM picks what finishing an objective hands out: an item, Ahn, and/or a library entry. */
export function ObjectiveRewardFields({
  objective: o,
  items,
  entries,
  onChange,
}: {
  objective: Objective;
  items: Record<string, ItemTemplate> | undefined;
  entries: Entries;
  onChange: (patch: Pick<Objective, "reward" | "handout">) => void;
}) {
  const setReward = (patch: Partial<QuestReward>) => {
    const next = { ...o.reward, ...patch };
    onChange({ reward: next.itemId || next.ahn ? next : undefined, handout: o.handout });
  };
  const handouts = Object.entries(entries)
    .filter(([, e]) => canPopup(e))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  return (
    <div className="row wrap objective-reward">
      <label className="row">
        <span className="muted small">Item</span>
        <select
          value={o.reward?.itemId ?? ""}
          onChange={(e) => {
            const t = items?.[e.target.value];
            setReward(e.target.value ? { itemId: e.target.value, itemName: t?.name || "Item", count: o.reward?.count ?? 1 } : { itemId: undefined, itemName: undefined, count: undefined });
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
      {o.reward?.itemId && (
        <label className="row">
          <span className="muted small">How many</span>
          <input type="number" min={1} max={MAX_DEAL_COUNT} value={o.reward.count ?? 1} onChange={(e) => setReward({ count: Number(e.target.value) })} />
        </label>
      )}
      <label className="row">
        <span className="muted small">Ahn</span>
        <input type="number" min={0} max={MAX_AHN} value={o.reward?.ahn ?? 0} onChange={(e) => setReward({ ahn: Number(e.target.value) })} />
      </label>
      <label className="row">
        <span className="muted small">Handout</span>
        <select value={o.handout ?? ""} onChange={(e) => onChange({ reward: o.reward, handout: e.target.value || undefined })}>
          <option value="">None</option>
          {o.handout && !entries[o.handout] && <option value={o.handout}>(deleted)</option>}
          {handouts.map(([eid, e]) => (
            <option key={eid} value={eid}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/**
 * Hands out what finishing an objective gives, from the GM screen: its reward through the host
 * (once, like a quest's), and its handout as a popup, shared with the same players in the library so
 * they can read it again. False if nothing went out.
 */
export function payObjective(
  a: { gameId: string; act: (action: TableAction) => boolean; questId: string; quest: Quest; objective: Objective; to: string[]; pile: boolean; entries: Entries | undefined },
): boolean {
  const { objective: o, to } = a;
  let paid = false;
  if (o.reward) {
    paid = a.act({ type: "payQuest", questId: a.questId, title: a.quest.title, reward: o.reward, objectiveId: o.id, objective: o.text, ...(to.length ? { to } : {}), ...(a.pile ? { pile: true } : {}) });
    if (!paid) return false;
  }
  const entry: LibraryEntry | undefined = o.handout ? a.entries?.[o.handout] : undefined;
  if (entry && canPopup(entry)) {
    const p = entryPopup(entry, POPUP_TEXT_MAX);
    if (a.act({ type: "sendPopup", title: p.title, text: p.text, ...(p.image ? { image: p.image } : {}), ...(to.length ? { to } : {}) })) {
      paid = true;
      const share = sharingWith(entry, to);
      if (share) void updateEntry(a.gameId, o.handout!, share).catch(() => {});
    }
  }
  return paid;
}
