import type { Dice, Page } from "../../../shared/character.ts";
import { guardDice, threatDice, unopposedDice } from "../../../shared/engine.ts";
import { isMassAttack, moveCost, pageRange } from "../../../shared/ruleset.ts";
import type { TableState } from "../../../shared/types.ts";
import { DiceIcon, dieRange } from "./DiceIcon.tsx";
import { pageOdds, percent } from "../../../shared/clashOdds.ts";
import type { SimOdds } from "../../../shared/autopilot.ts";
import { Overlay } from "./Overlay.tsx";
import { useT } from "../../i18n/index.ts";

const isOffensive = (d: Dice) => d.kind !== "block" && d.kind !== "evade";

/**
 * Die by die, how your Page would clash with theirs: each pair's Power ranges side by side, with
 * unpaired dice marked as hitting One-Sided or held as a Counter.
 */
export function ClashPreview({ mine, theirs, theirName, odds = false, sim, gm = false }: { mine: Page; theirs: Page; theirName: string; odds?: boolean; sim?: SimOdds; gm?: boolean }) {
  const a = mine.dice.filter((d) => !d.counter);
  const b = theirs.dice.filter((d) => !d.counter);
  const rows = Math.max(a.length, b.length);
  const t = useT();
  const fromDice = odds ? pageOdds(mine, theirs) : [];
  // From practice runs with the real rules when there are some: each pair's chance to win, in order.
  const chances = odds && sim ? fromDice.map((x, i) => (x && sim.dice[i] !== undefined ? { win: sim.dice[i], draw: 0, lose: 1 - sim.dice[i] } : x)) : fromDice;
  return (
    <div className="clash-preview" aria-label={t("slot.previewLabel", { page: theirs.name })}>
      <div className="cp-head muted small">
        <span>{mine.name || t("slot.yourPage")}</span>
        <span>{t("watch.vs")}</span>
        <span>{t("slot.theirPage", { name: theirName, page: theirs.name || t("dice.page") })}</span>
      </div>
      {Array.from({ length: rows }, (_, i) => {
        const x = a[i];
        const y = b[i];
        return (
          <div className="cp-row" key={i}>
            <span className="cp-die">{x ? <><DiceIcon dice={x} size={20} /> {dieRange(x)}</> : <span className="muted">—</span>}</span>
            <span className="cp-odds" title={chances[i] && !sim ? t("slot.oddsTitle", { win: percent(chances[i]!.win), draw: percent(chances[i]!.draw), lose: percent(chances[i]!.lose) }) : undefined}>
              {x && y ? (chances[i] ? t("slot.oddsWin", { win: percent(chances[i]!.win) }) : t("watch.clash")) : x ? (isOffensive(x) ? t("slot.hits") : t("slot.counter")) : y && isOffensive(y) ? t("slot.hitsYou") : "—"}
            </span>
            <span className="cp-die theirs">{y ? <>{dieRange(y)} <DiceIcon dice={y} size={20} /></> : <span className="muted">—</span>}</span>
          </div>
        );
      })}
      {odds && sim && <strong className="small cp-clash">{t("slot.oddsClash", { win: percent(sim.clash) })}</strong>}
      {odds && chances.some(Boolean) && <span className="muted small cp-note">{sim ? t(gm ? "slot.oddsSimGm" : "slot.oddsSimNote", { runs: sim.runs }) : t("slot.oddsNote")}</span>}
    </div>
  );
}

/**
 * Asked when slotting a single-target Page: one list of the target's Speed Dice. Pick a die, then
 * Clash with its Page or (when it isn't aimed at you) hit it Unopposed. A die holding a Page shows a
 * clash preview. The GM (`gm`) has full control: Clash or Unopposed, even onto a Page aimed at them.
 * With the Game setting "Weapon properties": a Page from an Offensive Weapon can resolve the Clash
 * right away, and a Defensive Weapon's Page aimed at a target out of range can only Clash with
 * their Page aimed at an ally within range.
 */
export function SlotChoice({
  table,
  page,
  meId,
  targetId,
  onPick,
  onClose,
  gm = false,
  odds = gm,
  simOdds,
}: {
  table: TableState;
  page: Page;
  meId: string | undefined;
  targetId: string;
  onPick: (how: { targetDie?: number; unopposed?: boolean; resolveNow?: boolean }) => void;
  onClose: () => void;
  /** The GM choosing for their own character: Clash or Unopposed onto any die, even one aimed at it. */
  gm?: boolean;
  /** Show each die's chance to win: always for the GM, for players with the Game setting "Players see clash odds". */
  odds?: boolean;
  /**
   * Odds from practice runs with the real rules for one of their dice, when the screen can work them
   * out: always on the hosting GM screen; for players only when the GM shows the target's Passives.
   */
  simOdds?: (targetDie: number) => SimOdds | undefined;
}) {
  const c = table.combat!;
  const t = useT();
  const target = table.tokens[targetId];
  const me = meId ? table.tokens[meId] : undefined;
  const count = c.order.find((x) => x.tokenId === targetId)?.dice ?? 0;
  // A Defensive Weapon guarding an ally: past the Page's range, only the dice whose Page is aimed at an ally within it.
  const guarding = !!me && !!target && moveCost(me, target) > pageRange(page);
  const guard = guarding && me ? guardDice(table, me, page, targetId) : [];
  // Their dice whose Page is aimed at you can only be Clashed; the others can also be hit Unopposed.
  const threats = me ? threatDice(table, me, targetId) : [];
  const open = me ? unopposedDice(table, me, targetId) : [];
  const offensive = page.weaponStyle === "offensive";
  const held = (i: number) => c.slots.find((s) => s.ownerId === targetId && s.die === i && c.pages[s.pageId]?.type !== "instant");
  // Mirrors the engine: a free Page on that die clashes; a Mass Attack only if it's aimed at you.
  const clashesWith = (i: number) => {
    const s = held(i);
    const p = s && c.pages[s.pageId];
    if (!s || !p || s.clashWith) return undefined;
    if (isMassAttack(p.type) && !s.targets.some((x) => x.tokenId === meId)) return undefined;
    return p;
  };
  const describe = (i: number) => {
    const s = held(i);
    if (!s) return t("slot.empty");
    const name = c.pages[s.pageId]?.name || t("slot.aPage");
    const at = s.targets.map((x) => table.tokens[x.tokenId]?.name).join(", ");
    return `${name}${at ? ` → ${at}` : ""}${s.clashWith ? ` ${t("slot.alreadyClashing")}` : ""}`;
  };
  /**
   * One of their Speed Dice, with what you can do against it: a die whose Page is aimed at you can
   * only be Clashed; a die whose Page is aimed at someone else can be Clashed or hit Unopposed; an
   * empty die is just attacked.
   */
  const dieCard = (i: number, label: string) => {
    const theirs = clashesWith(i);
    const aimedAtMe = threats.includes(i);
    const blocked = guarding && !guard.includes(i);
    const canUnopposed = !guarding && !!theirs && (gm || (!aimedAtMe && open.includes(i)));
    const name = me?.name ?? t("slot.them");
    const note = blocked
      ? gm ? t("slot.notAllyTheir", { name }) : t("slot.notAllyYour")
      : aimedAtMe && !gm
        ? t("slot.aimedAtYouOnly")
        : theirs
          ? gm ? t(aimedAtMe ? "slot.aimedAtThem" : "slot.notAimedAtThem", { name }) : t("slot.notAimedAtYou")
          : "";
    return (
      <div className={"die-card" + (blocked ? " disabled" : "")}>
        <div className="die-card-head">
          <strong>{label}</strong>
          <span className="muted small">{describe(i)}</span>
          {note && <span className="muted small">{note}</span>}
        </div>
        {theirs && <ClashPreview mine={page} theirs={theirs} theirName={target?.name ?? t("dice.them")} odds={odds} gm={gm} sim={odds && simOdds ? simOdds(i) : undefined} />}
        <div className="die-card-actions">
          <button type="button" disabled={blocked} onClick={() => onPick({ targetDie: i })}>
            {theirs ? t("watch.clash") : t("slot.attack")}
          </button>
          {canUnopposed && (
            <button type="button" onClick={() => onPick({ targetDie: i, unopposed: true })} title={gm ? t("slot.unopposedTheirHint", { name }) : t("slot.unopposedHint")}>
              {t("slot.unopposed")}
            </button>
          )}
          {offensive && theirs && !isMassAttack(theirs.type) && !blocked && (
            <button type="button" className="resolve-now" onClick={() => onPick({ targetDie: i, resolveNow: true })} title={t("slot.clashNowHint")}>
              {t("slot.clashNow")}
            </button>
          )}
        </div>
      </div>
    );
  };
  const dice = Math.max(1, count);
  return (
    <Overlay title={t("slot.title", { page: page.name || t("dice.page"), name: target?.name ?? t("slot.target") })} onClose={onClose}>
      {guarding && <p className="muted small">{t("slot.guarding", { name: target?.name ?? "" })}</p>}
      <p className="muted small">
        {dice > 1 ? t("slot.pickDie", { name: target?.name ?? "", n: dice }) : t("slot.oneDie", { name: target?.name ?? "" })}
      </p>
      <ul className="plain dice-list">
        {Array.from({ length: dice }, (_, i) => (
          <li key={i}>{dieCard(i, t("slot.speedDie", { n: i + 1 }))}</li>
        ))}
      </ul>
    </Overlay>
  );
}
