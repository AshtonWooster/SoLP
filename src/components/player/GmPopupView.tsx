import { ANY_STAT, POPUP_STATS, statLabel } from "../../../shared/popups.ts";
import { dealSummary } from "../../../shared/rewards.ts";
import { STORY_DIE } from "../../../shared/ruleset.ts";
import type { DealOutcome, PlayerPopup, PopupDeal } from "../../../shared/types.ts";
import { AnyStatIcon } from "../LorIcons.tsx";
import { Overlay } from "./Overlay.tsx";
import { StableLabel } from "../StableLabel.tsx";
import { t, useT } from "../../i18n/index.ts";

/** What the player reads about a deal before it's settled. */
function dealAsk(d: PopupDeal): string {
  const what = dealSummary(d);
  if (d.kind === "cost") {
    return d.when === "roll" ? t("popup.rollToKeep", { n: d.need ?? 0, what }) : t("popup.youLose", { what });
  }
  return d.when === "roll" ? t("popup.rollToGet", { n: d.need ?? 0, what }) : d.when === "buy" ? t("popup.forSale", { what }) : t("popup.youGet", { what });
}

const OUTCOME_TEXT: Record<DealOutcome, (what: string) => string> = {
  gained: (what) => t("popup.gained", { what }),
  missed: (what) => t("popup.missed", { what }),
  lost: (what) => t("popup.lost", { what }),
  kept: () => t("popup.kept"),
  full: (what) => t("popup.full", { what }),
  none: () => t("popup.none"),
  nosheet: () => t("popup.nosheet"),
};

/**
 * A popup the GM sent this player: any mix of text, an image, a Story Roll prompt and a reward or cost. The roll goes
 * in the table log like any Story Roll; closing it hides it for good on this player's screens.
 */
export function GmPopupView({
  popup,
  more,
  stats,
  canRoll,
  onRoll,
  onBuy,
  onTake,
  ahn,
  onClose,
}: {
  popup: PlayerPopup;
  /** How many more popups are waiting behind this one. */
  more: number;
  /** The player's Stats, for the bonus each adds. */
  stats: Record<string, number>;
  /** False until the player has a token on the table. */
  canRoll: boolean;
  onRoll: (stat?: string) => void;
  /** Pays the popup's price for its reward. */
  onBuy: () => void;
  /** Takes one of an item from the popup's loot pile. */
  onTake?: (itemId: string) => void;
  /** The player's Ahn, for a popup selling something. */
  ahn: number;
  onClose: () => void;
}) {
  const roll = popup.roll;
  const deal = popup.deal;
  const buying = deal?.when === "buy" && !popup.outcome;
  useT();
  const bonus = (key: string) => {
    const v = stats[key] ?? 0;
    return `${v >= 0 ? "+" : ""}${v}`;
  };
  return (
    <Overlay title={popup.title || t("popup.fromGm")} onClose={onClose}>
      <div className="gm-popup">
        {popup.image && <img className="gm-popup-image" src={popup.image} alt="" />}
        {popup.text && <p className="gm-popup-text">{popup.text}</p>}
        {deal && (
          <div className={`gm-popup-deal ${deal.kind}`}>
            <strong>{deal.kind === "cost" ? t("popup.cost") : t("popup.reward")}</strong>
            <p>{popup.outcome ? OUTCOME_TEXT[popup.outcome](dealSummary(deal)) : dealAsk(deal)}</p>
            {buying && (
              <>
                <button type="button" className="big-button" disabled={ahn < (deal.price ?? 0)} onClick={onBuy}>
                  {t("popup.buyFor", { n: deal.price ?? 0 })}
                </button>
                <p className="muted small">{t("popup.youHave", { n: ahn })}</p>
              </>
            )}
          </div>
        )}
        {popup.loot && (
          <div className="gm-popup-deal reward gm-popup-loot">
            <strong>{t("popup.loot")}</strong>
            {popup.loot.ahnEach ? <p className="small">{t("popup.ahnShare", { n: popup.loot.ahnEach })}</p> : null}
            {popup.loot.items.length > 0 && (
              <ul className="plain loot-list">
                {popup.loot.items.map((i) => (
                  <li key={i.itemId} className="row-between">
                    <span>
                      {i.itemName} <span className="muted small">{t("popup.left", { left: i.left, n: i.count })}{popup.loot!.mine?.[i.itemId] ? ` · ${t("popup.youTook", { n: popup.loot!.mine[i.itemId] })}` : ""}</span>
                    </span>
                    <button type="button" disabled={i.left <= 0 || !onTake} onClick={() => onTake?.(i.itemId)}>
                      {t("popup.takeOne")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted small">{t("popup.lootHint")}</p>
          </div>
        )}
        {roll && (
          <div className="gm-popup-roll">
            {popup.rolled !== undefined ? (
              <p role="status">
                <strong>{t("popup.rolled", { n: popup.rolled })}</strong> <span className="muted small">{t("popup.inLog")}</span>
              </p>
            ) : roll.stat === ANY_STAT ? (
              <>
                <p className="muted small">{t("popup.pickStat", { die: STORY_DIE })}</p>
                <div className="story-grid">
                  {POPUP_STATS.map((s) => (
                    <button type="button" key={s.key} className="story-stat" disabled={!canRoll} onClick={() => onRoll(s.key)}>
                      <span className="story-name">
                        <AnyStatIcon stat={s.key} /> {s.label}
                      </span>
                      <span className="muted">{bonus(s.key)}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button type="button" className="big-button" disabled={!canRoll} onClick={() => onRoll()}>
                {t("popup.roll", { stat: statLabel(roll.stat), die: STORY_DIE, bonus: bonus(roll.stat) })}
              </button>
            )}
            {!canRoll && popup.rolled === undefined && <p className="muted small">{t("popup.rollLater")}</p>}
          </div>
        )}
        <div className="row-between">
          <span className="muted small">{more > 0 ? t("popup.more", { n: more }) : ""}</span>
          <button type="button" onClick={onClose}>
            <StableLabel
              labels={roll ? [t("common.close"), t("popup.next"), t("popup.closeNoRoll")] : buying ? [t("common.close"), t("popup.next"), t("popup.noThanks")] : [t("common.close"), t("popup.next")]}
              show={(roll && popup.rolled === undefined) || buying ? 2 : more > 0 ? 1 : 0}
            />
          </button>
        </div>
      </div>
    </Overlay>
  );
}
