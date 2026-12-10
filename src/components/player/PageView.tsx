import type { Page } from "../../../shared/character.ts";
import { DieEffectNames, PageEffectNames } from "../effects/library.tsx";
import { DiceIcon, dieClass, dieName, dieRange } from "./DiceIcon.tsx";
import { useT } from "../../i18n/index.ts";
import { PvCard } from "./LorCard.tsx";
import { Overlay } from "./Overlay.tsx";
import { RulesText } from "../rules/RulesRef.tsx";

/**
 * The enlarged Page, laid out like Library of Ruina: the card on the left (cost, type, name, art,
 * dice), and on the right each die with its Power range and everything that applies to it.
 * Opening it never selects or plays the Page.
 */
export function PageView({
  page,
  onClose,
  action,
  from,
}: {
  page: Page;
  /** The Weapon it comes from, when the character has more than one. */
  from?: string;
  onClose: () => void;
  /** e.g. "Select this Page", when it can be selected from here. */
  action?: { label: string; run: () => void; disabled?: boolean };
}) {
  const t = useT();
  return (
    <Overlay title={page.name || t("dice.page")} onClose={onClose}>
      <PageDetail page={page} from={from} />
      <div className="row pv-actions">
        {action && (
          <button type="button" className="big-button" disabled={action.disabled} onClick={action.run}>
            {action.label}
          </button>
        )}
        <button type="button" onClick={onClose}>
          {t("common.close")}
        </button>
      </div>
    </Overlay>
  );
}

/** The enlarged Page itself (card and dice), without the popup around it. */
export function PageDetail({ page, from }: { page: Page; from?: string }) {
  const t = useT();
  return (
    <div className={"page-view" + (page.kind === "special" ? " special" : "")}>
      <PvCard page={page} from={from} />

      <div className="pv-detail">
        {page.effect && (
          <p className="pv-page-effect">
            <RulesText text={page.effect} />
          </p>
        )}
        <PageEffectNames page={page} />
        <ul className="pv-dice-list">
          {page.dice.map((d) => (
            <li key={d.id} className={dieClass(d.kind)}>
              <DiceIcon dice={d} size={30} />
              <span className="pv-range" title={`1d${d.sides}${d.basePower >= 0 ? "+" : ""}${d.basePower}`}>
                {dieRange(d)}
              </span>
              <span className="pv-die-text">
                {d.counter && <span className="pv-counter">{t("dice.counterDie", { kind: dieName(d.kind) })} </span>}
                <RulesText text={d.effect ?? ""} />
                <DieEffectNames dice={d} />
              </span>
            </li>
          ))}
          {page.dice.length === 0 && <li className="muted">{t("dice.noDice")}</li>}
        </ul>
      </div>
    </div>
  );
}
