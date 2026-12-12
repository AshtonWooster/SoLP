// The GM screen's "Needs you" tray (shared/gmInbox.ts): questions, crafting requests, item trades,
// sheet changes and notice prompts, oldest first, each with its own buttons. Nothing here is stored:
// the buttons send the same table actions (or the same sheet write) the other menus do.
import { ArrowLeftRight, Check, CircleHelp, Eye, Hammer, PencilLine, Split, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { doc, setDoc } from "firebase/firestore";
import { db, friendlyError } from "../firebase.ts";
import { INBOX_KIND_LABELS, inboxCounts, waitingFor, type InboxItem, type InboxKind } from "../../shared/gmInbox.ts";
import { approveEdits, rejectEdits } from "../../shared/permissions.ts";
import type { Character } from "../../shared/character.ts";
import type { TableAction } from "../../shared/types.ts";
import { ignoreNoticeCheck } from "./maps/SecretsPanel.tsx";
import { toast } from "./feedback/toastStore.ts";

const ICONS: Record<InboxKind, ReactNode> = {
  question: <CircleHelp aria-hidden="true" />,
  craft: <Hammer aria-hidden="true" />,
  trade: <ArrowLeftRight aria-hidden="true" />,
  edit: <PencilLine aria-hidden="true" />,
  notice: <Eye aria-hidden="true" />,
  choice: <Split aria-hidden="true" />,
};

export function NeedsYou({
  gameId,
  items,
  characters,
  act,
  onDone,
}: {
  gameId: string;
  items: InboxItem[];
  characters: Record<string, Character> | undefined;
  act: (a: TableAction) => boolean;
  /** Called after an item is handled (so a notice prompt waved off redraws the badge). */
  onDone?: () => void;
}) {
  const [filter, setFilter] = useState<InboxKind | "all">("all");
  const counts = inboxCounts(items);
  const shown = filter === "all" ? items : items.filter((i) => i.kind === filter);
  const now = Date.now();
  if (!items.length) {
    return (
      <div className="needs-you">
        <p className="muted small empty-note">Nothing is waiting on you. Questions, crafting requests, trades and sheet changes show up here.</p>
      </div>
    );
  }
  return (
    <div className="needs-you">
      <div className="row wrap needs-you-filters" role="group" aria-label="Show">
        <button type="button" className={"chip" + (filter === "all" ? " active" : "")} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
          All {items.length}
        </button>
        {(Object.keys(INBOX_KIND_LABELS) as InboxKind[]).filter((k) => counts[k]).map((k) => (
          <button key={k} type="button" className={"chip" + (filter === k ? " active" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {INBOX_KIND_LABELS[k]} {counts[k]}
          </button>
        ))}
      </div>
      <ul className="plain needs-you-list">
        {shown.map((i) => (
          <li key={i.key} className={"needs-you-item kind-" + i.kind}>
            <span className="needs-you-icon">{ICONS[i.kind]}</span>
            <div className="needs-you-body">
              <div className="row-between">
                <span>
                  <strong>{i.who}</strong> {i.text}
                </span>
                <span className="muted small needs-you-age">{waitingFor(i.at, now)}</span>
              </div>
              {i.detail && <div className="muted small">{i.detail}</div>}
              <Actions item={i} gameId={gameId} characters={characters} act={act} onDone={onDone} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Actions({ item, gameId, characters, act, onDone }: { item: InboxItem; gameId: string; characters: Record<string, Character> | undefined; act: (a: TableAction) => boolean; onDone?: () => void }) {
  const [reply, setReply] = useState<string | null>(null);
  const r = item.ref;
  const btn = (label: string, onClick: () => void, primary = false, icon?: ReactNode) => (
    <button type="button" className={"small" + (primary ? " primary" : "")} onClick={onClick}>
      {icon}
      {label}
    </button>
  );
  switch (item.kind) {
    case "question":
      if (reply !== null)
        return (
          <form
            className="row needs-you-actions"
            onSubmit={(e) => {
              e.preventDefault();
              if (reply.trim() && act({ type: "answerGm", questionId: r.questionId!, answer: reply })) setReply(null);
            }}
          >
            <input autoFocus maxLength={200} value={reply} placeholder="Your answer" aria-label="Your answer" onChange={(e) => setReply(e.target.value)} />
            <button type="submit" className="small primary">
              Send
            </button>
            <button type="button" className="small" onClick={() => setReply(null)}>
              Cancel
            </button>
          </form>
        );
      return (
        <div className="row wrap needs-you-actions">
          {btn("Yes", () => act({ type: "answerGm", questionId: r.questionId!, answer: "Yes" }), true, <Check aria-hidden="true" />)}
          {btn("No", () => act({ type: "answerGm", questionId: r.questionId!, answer: "No" }), false, <X aria-hidden="true" />)}
          {btn("Reply…", () => setReply(""))}
          <button type="button" className="link small" onClick={() => act({ type: "dismissQuestion", questionId: r.questionId! })}>
            Dismiss
          </button>
        </div>
      );
    case "craft":
      return (
        <div className="row wrap needs-you-actions">
          {btn("Approve", () => act({ type: "approveCraft", craftId: r.craftId! }), true)}
          {btn("Decline", () => act({ type: "declineCraft", craftId: r.craftId! }))}
          <span className="muted small">Change the target or give a bonus from Popups.</span>
        </div>
      );
    case "trade":
      return (
        <div className="row wrap needs-you-actions">
          {btn("Approve", () => act({ type: "settleTransfer", transferId: r.transferId!, approve: true }), true)}
          {btn("Decline", () => act({ type: "settleTransfer", transferId: r.transferId!, approve: false }))}
        </div>
      );
    case "edit": {
      const sheet = (fn: typeof approveEdits) => async () => {
        const c = characters?.[r.uid!];
        if (!c) return;
        const next = structuredClone(c);
        fn(next, r.editKey!);
        try {
          await setDoc(doc(db, "games", gameId, "characters", r.uid!), { ...next, updatedAt: Date.now() });
        } catch (err) {
          toast(friendlyError(err), "bad");
        }
      };
      return (
        <div className="row wrap needs-you-actions">
          {btn("Approve", sheet(approveEdits), true)}
          {btn("Reject", sheet(rejectEdits))}
          <Link className="small" to={`/games/${gameId}/characters/${r.uid}`} target="_blank" rel="noreferrer">
            See sheet
          </Link>
        </div>
      );
    }
    case "choice":
      return (
        <div className="row wrap needs-you-actions">
          {(r.options ?? []).map((label, i) => (
            <span key={i}>{btn(label, () => act({ type: "chooseEffect", choiceId: r.choiceId!, index: i }), i === r.fallback)}</span>
          ))}
        </div>
      );
    case "notice":
      return (
        <div className="row wrap needs-you-actions">
          {btn("Roll Insight", () => act({ type: "noticeRoll", tokenId: r.tokenId!, ...(r.wallId ? { wallId: r.wallId } : { itemId: r.itemId }) }), true)}
          <button
            type="button"
            className="link small"
            onClick={() => {
              ignoreNoticeCheck({ token: { id: r.tokenId! }, itemId: r.itemId, wallId: r.wallId });
              onDone?.();
            }}
          >
            Ignore
          </button>
        </div>
      );
  }
}
