import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { Page } from "../../../shared/character.ts";
import { withheld } from "../../../shared/secrets.ts";
import { KO_RECOVERY_ROLL, KO_UPKEEPS, PANIC_RECOVERY_ROLL } from "../../../shared/ruleset.ts";
import type { EffectDef } from "../../../shared/effects.ts";
import type { TableState, Token } from "../../../shared/types.ts";
import { EffectsBar } from "../effects/StatusIcons.tsx";
import { Overlay } from "./Overlay.tsx";
import { PageCard } from "./PageCard.tsx";
import { ClashPreview } from "./SlotChoice.tsx";
import { speedDiceOf } from "./speedDice.ts";
import { useT } from "../../i18n/index.ts";

const MAX = { hp: "maxHp", sanity: "maxSanity", stagger: "maxStagger", light: "maxLight" } as const;

/** A character's portrait, or their initial on their token color. */
export function Portrait({ token, size = 48 }: { token?: Token; size?: number }) {
  return (
    <span className="portrait" style={{ width: size, height: size, background: token?.portrait ? undefined : token?.color }}>
      {token?.portrait ? <img src={token.portrait} alt="" /> : <span>{(token?.name ?? "?").charAt(0).toUpperCase()}</span>}
    </span>
  );
}

/** Inspect other characters: their Speed Dice, the Page on each, and its targets with any response. */
export function CycleCharacters({
  table,
  meId,
  library,
  onClose,
  onOpenPage,
  recovery,
  revive,
}: {
  table: TableState;
  meId?: string;
  library: Record<string, EffectDef>;
  onClose: () => void;
  onOpenPage: (p: Page) => void;
  /** Panic recovery on a Panicking ally: which characters get the button, and why it can't be used now ("" when it can). */
  recovery?: { shows: (t: Token) => boolean; blocked: string; onUse: (t: Token) => void };
  /** Reviving a Knocked Out ally (Game setting "Knocked Out rules"), the same way. */
  revive?: { shows: (t: Token) => boolean; blocked: string; onUse: (t: Token) => void };
}) {
  const c = table.combat;
  const ids = c ? c.order.map((x) => x.tokenId) : Object.keys(table.tokens);
  const others = ids.map((id) => table.tokens[id]).filter((t): t is Token => !!t && t.id !== meId);
  const [pickedId, setPickedId] = useState(others[0]?.id ?? "");
  const [open, setOpen] = useState(false);
  const who = table.tokens[pickedId];
  const dice = c?.order.find((x) => x.tokenId === pickedId)?.dice ?? 0;
  const r = who?.resources;
  const t = useT();

  return (
    <Overlay title={t("cycle.title")} onClose={onClose}>
      {others.length === 0 ? (
        <p className="muted">{t("cycle.noOne")}</p>
      ) : (
        <>
          <div className="char-dropdown">
            <button type="button" className="char-dropdown-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <Portrait token={who} size={32} /> <span>{who?.name ?? t("cycle.pick")}</span> <ChevronDown aria-hidden="true" />
            </button>
            {open && (
              <ul className="char-dropdown-list" role="listbox">
                {others.map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={x.id === pickedId}
                      onClick={() => {
                        setPickedId(x.id);
                        setOpen(false);
                      }}
                    >
                      <Portrait token={x} size={28} /> {x.name} <span className="muted small">({t(`play.side.${x.side}`)})</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {who && r && (
            <div className="cycle-char">
              <div className="cycle-head">
                <Portrait token={who} size={88} />
                <div>
                  <h3>{who.name}</h3>
                  <div className="mini-res">
                    {(["hp", "sanity", "stagger", "light"] as const).map((k) => (
                      <span className={`res-${k}`} key={k}>
                        {withheld(who, k) ? "?" : `${r[k]}/${r[MAX[k]]}`}
                      </span>
                    ))}
                  </div>
                  <EffectsBar key={who.id} className="cycle-effects" effects={who.effects ?? []} library={library} size={40} />
                </div>
              </div>
              {recovery?.shows(who) && (
                <div className="panic-recovery">
                  <button type="button" className="big-button" disabled={!!recovery.blocked} onClick={() => recovery.onUse(who)}>
                    {t("cycle.panicRecovery")}
                  </button>
                  <span className="muted small">{recovery.blocked ||
                      t("cycle.panicRecoveryHint", { bonus: who.status?.panicRecoveryFails ? t("cycle.fromFails", { n: who.status.panicRecoveryFails }) : "", need: PANIC_RECOVERY_ROLL, name: who.name })}</span>
                </div>
              )}
              {who.status?.dead ? (
                <p className="ko-note">{t("cycle.dead")}</p>
              ) : (
                who.status?.knockedOut &&
                c?.knockOutRules &&
                who.side === "player" && (
                  <p className="ko-note">
                    {t("cycle.knockedOut", { n: KO_UPKEEPS - (who.status.koUpkeeps ?? 0) })}
                  </p>
                )
              )}
              {revive?.shows(who) && (
                <div className="panic-recovery">
                  <button type="button" className="big-button" disabled={!!revive.blocked} onClick={() => revive.onUse(who)}>
                    {t("cycle.revive")}
                  </button>
                  <span className="muted small">{revive.blocked ||
                      t("cycle.reviveHint", { bonus: who.status?.koRecoveryFails ? t("cycle.fromFails", { n: who.status.koRecoveryFails }) : "", need: KO_RECOVERY_ROLL, name: who.name, stat: c?.reviveWithMedicine ? "Medicine" : "Temperance" })}</span>
                </div>
              )}
              {!c && <p className="muted">{t("play.notInCombat")}</p>}
              {c && dice === 0 && <p className="muted">{t("cycle.notInOrder")}</p>}
              {c && <SpeedDiceRows table={table} tokenId={who.id} onOpenPage={onOpenPage} />}
            </div>
          )}
        </>
      )}
    </Overlay>
  );
}

/**
 * A character's Speed Dice, one row each: the Page on it, its targets and each target's response.
 * With `preview`, a target answering with a Page also shows the clash preview against it.
 */
export function SpeedDiceRows({
  table,
  tokenId,
  onOpenPage,
  preview = false,
  odds = false,
}: {
  table: TableState;
  tokenId: string;
  onOpenPage: (p: Page) => void;
  preview?: boolean;
  /** Clash previews show each die's chance to win. */
  odds?: boolean;
}) {
  const t = useT();
  return (
    <>
      {speedDiceOf(table, tokenId).map(({ die, slot, page, mass, targets }) => (
        <section className="speed-die-row" key={die}>
          <h4>{t("dice.speedDie", { n: die + 1 })}</h4>
          <div className="sd-body">
            <div className="sd-page">
              <span className="sd-col">{t("dice.page")}</span>
              {page ? <PageCard page={page} size="small" onClick={() => onOpenPage(page)} /> : <span className="muted small">{t("dice.noPage")}</span>}
            </div>
            {/* Only a Mass Attack's many targets get a scrolling list; with previews, the whole panel scrolls instead. */}
            <div className={"sd-targets" + (mass && !preview ? " mass" : "")}>
              <span className="sd-col">{t("dice.targets")}</span>
              <span className="sd-col">{t("dice.response")}</span>
              {targets.map((x) => {
                const target = table.tokens[x.tokenId];
                const rp = x.responsePage;
                return (
                  <div className="sd-target" key={x.tokenId}>
                    <span className="sd-who">
                      <Portrait token={target} size={44} />
                      <span className="small">{target?.name}</span>
                    </span>
                    <span className="sd-resp">{rp ? <PageCard page={rp} size="small" onClick={() => onOpenPage(rp)} /> : <span className="muted small">{t("dice.oneSided")}</span>}</span>
                    {preview && page && rp && <ClashPreview mine={page} theirs={rp} theirName={target?.name ?? t("dice.them")} odds={odds} />}
                  </div>
                );
              })}
              {!slot && <span className="muted small">—</span>}
            </div>
          </div>
          {mass && !preview && targets.length > 2 && <p className="muted small sd-more">{t("dice.scrollAll", { n: targets.length })}</p>}
        </section>
      ))}
    </>
  );
}
