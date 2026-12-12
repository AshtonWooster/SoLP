// The Rank Up card on the phone (shared/rankUp.ts): after the GM raises this character's Rank, what
// it gained and what's left to spend, with a link to the sheet. The Rank last seen stays on this device.
import { ArrowUpCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Character } from "../../../shared/character.ts";
import type { StatFormulas } from "../../../shared/formulas.ts";
import { rankSeenKey, rankUpGains, rankUpTodo, rankUpToShow } from "../../../shared/rankUp.ts";
import { useT } from "../../i18n/index.ts";
import { Overlay } from "./Overlay.tsx";

function readSeen(key: string): number | undefined {
  try {
    const v = localStorage.getItem(key);
    return v === null ? undefined : Number(v);
  } catch {
    return undefined;
  }
}

function writeSeen(key: string, rank: number) {
  try {
    localStorage.setItem(key, String(rank));
  } catch {
    // Private mode: the card may show again next time, which is harmless.
  }
}

export function RankUpCard({ gameId, uid, c, formulas, enabled, sheetUrl }: { gameId: string; uid: string; c: Character | undefined; formulas: StatFormulas; enabled: boolean; sheetUrl: string }) {
  const t = useT();
  const [from, setFrom] = useState<number | null>(null);
  const rank = c?.rank;
  useEffect(() => {
    if (rank === undefined) return;
    const key = rankSeenKey(gameId, uid);
    const r = rankUpToShow(readSeen(key), rank);
    if (r.show && enabled) setFrom(r.from);
    // Remember it now: closing the card, or the setting being off, both count as seen.
    writeSeen(key, rank);
  }, [gameId, uid, rank, enabled]);
  if (from === null || !c) return null;
  const gains = rankUpGains(c, from, formulas);
  const todo = rankUpTodo(c);
  return (
    <Overlay title={t("rankUp.title", { rank: c.rank })} onClose={() => setFrom(null)} className="rank-up">
      <div className="rank-up-head">
        <ArrowUpCircle aria-hidden="true" />
        <div>
          <div className="rank-up-ranks">
            {t("rankUp.from", { from, to: c.rank })}
          </div>
          <div className="muted small">{t("rankUp.lead")}</div>
        </div>
      </div>
      {gains.length > 0 && (
        <ul className="plain rank-up-gains">
          {gains.map((g) => (
            <li key={g.label}>
              <span>{g.label}</span>
              <span>
                <span className="muted">{g.from}</span> → <strong>{g.to}</strong>
              </span>
            </li>
          ))}
        </ul>
      )}
      {todo.length > 0 && (
        <>
          <h3>{t("rankUp.todo")}</h3>
          <ul className="rank-up-todo">
            {todo.map((x) => (
              <li key={x.key}>{t(`rankUp.todo.${x.key}`, { count: x.count })}</li>
            ))}
          </ul>
        </>
      )}
      <div className="row">
        <Link className="big-button" to={sheetUrl}>
          {t("rankUp.openSheet")}
        </Link>
        <button type="button" onClick={() => setFrom(null)}>
          {t("rankUp.later")}
        </button>
      </div>
    </Overlay>
  );
}
