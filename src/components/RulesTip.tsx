import { useEffect, useRef, useState } from "react";
import { GraduationCap, X } from "lucide-react";
import type { GameDoc, TableState } from "../../shared/types.ts";
import { rulesTipsOn, tipsBetween, tipToShow, type RulesTipText, type TipKind } from "../../shared/rulesTips.ts";

/** Tips this device has already shown, in any game. */
const KEY = "solp-rules-tips-seen";

function seenTips(): TipKind[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function markSeen(k: TipKind) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...seenTips(), k])]));
  } catch {
    // Private mode: the tip may show again next time, which is harmless.
  }
}

/**
 * Game setting "Rules tips during play": the first Clash, Mass Attack, Stagger or Panic this device
 * sees shows a tip, once, with a link to its lesson. Pass the table as the screen shows it, so the
 * tip comes once the Clash has played. Renders nothing while the setting is off.
 */
export function RulesTip({ game, table }: { game: GameDoc | undefined; table: TableState | undefined }) {
  const prev = useRef<TableState | undefined>(undefined);
  const [tip, setTip] = useState<RulesTipText | null>(null);
  const on = rulesTipsOn(game);

  useEffect(() => {
    const before = prev.current;
    prev.current = table;
    if (!on || tip) return;
    const next = tipToShow(game, tipsBetween(before, table), seenTips());
    if (next) {
      markSeen(next.kind);
      setTip(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, on]);

  if (!on || !tip) return null;
  return (
    <aside className="rules-tip" role="status" aria-live="polite">
      <GraduationCap size={20} aria-hidden />
      <div>
        <strong>{tip.title}</strong>
        <p>{tip.text}</p>
        <a href={`/learn/${tip.lesson}`} target="_blank" rel="noreferrer">
          Practise it in a lesson
        </a>
      </div>
      <button type="button" className="toast-close" aria-label="Close tip" onClick={() => setTip(null)}>
        <X size={16} />
      </button>
    </aside>
  );
}
