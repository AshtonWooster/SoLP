import type { Dice, Page } from "../../../shared/character.ts";
import { guardDice, threatDice, unopposedDice } from "../../../shared/engine.ts";
import { isMassAttack, moveCost, pageRange } from "../../../shared/ruleset.ts";
import type { TableState } from "../../../shared/types.ts";
import { DiceIcon, dieRange } from "./DiceIcon.tsx";
import { Overlay } from "./Overlay.tsx";

const isOffensive = (d: Dice) => d.kind !== "block" && d.kind !== "evade";

/**
 * Die by die, how your Page would clash with theirs: each pair's Power ranges side by side, with
 * unpaired dice marked as hitting One-Sided or held as a Counter.
 */
export function ClashPreview({ mine, theirs, theirName }: { mine: Page; theirs: Page; theirName: string }) {
  const a = mine.dice.filter((d) => !d.counter);
  const b = theirs.dice.filter((d) => !d.counter);
  const rows = Math.max(a.length, b.length);
  return (
    <div className="clash-preview" aria-label={`Clash preview against ${theirs.name}`}>
      <div className="cp-head muted small">
        <span>{mine.name || "Your Page"}</span>
        <span>vs</span>
        <span>
          {theirName}'s {theirs.name || "Page"}
        </span>
      </div>
      {Array.from({ length: rows }, (_, i) => {
        const x = a[i];
        const y = b[i];
        return (
          <div className="cp-row" key={i}>
            <span className="cp-die">{x ? <><DiceIcon dice={x} size={20} /> {dieRange(x)}</> : <span className="muted">—</span>}</span>
            <span className="cp-odds">
              {x && y ? "Clash" : x ? (isOffensive(x) ? "Hits" : "Counter") : y && isOffensive(y) ? "Hits you" : "—"}
            </span>
            <span className="cp-die theirs">{y ? <>{dieRange(y)} <DiceIcon dice={y} size={20} /></> : <span className="muted">—</span>}</span>
          </div>
        );
      })}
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
}: {
  table: TableState;
  page: Page;
  meId: string | undefined;
  targetId: string;
  onPick: (how: { targetDie?: number; unopposed?: boolean; resolveNow?: boolean }) => void;
  onClose: () => void;
  /** The GM choosing for their own character: Clash or Unopposed onto any die, even one aimed at it. */
  gm?: boolean;
}) {
  const c = table.combat!;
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
    if (isMassAttack(p.type) && !s.targets.some((t) => t.tokenId === meId)) return undefined;
    return p;
  };
  const describe = (i: number) => {
    const s = held(i);
    if (!s) return "Empty";
    const name = c.pages[s.pageId]?.name || "A Page";
    const at = s.targets.map((t) => table.tokens[t.tokenId]?.name).join(", ");
    return `${name}${at ? ` → ${at}` : ""}${s.clashWith ? " (already clashing)" : ""}`;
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
    const you = gm ? (me?.name ?? "them") : "you";
    const note = blocked
      ? `Not aimed at an ally within ${gm ? `${you}'s` : "your"} range`
      : aimedAtMe && !gm
        ? "Aimed at you: you can only Clash with it"
        : theirs
          ? `${aimedAtMe ? "Aimed" : "Not aimed"} at ${you}: Clash with it, or hit Unopposed`
          : "";
    return (
      <div className={"die-card" + (blocked ? " disabled" : "")}>
        <div className="die-card-head">
          <strong>{label}</strong>
          <span className="muted small">{describe(i)}</span>
          {note && <span className="muted small">{note}</span>}
        </div>
        {theirs && <ClashPreview mine={page} theirs={theirs} theirName={target?.name ?? "Their"} />}
        <div className="die-card-actions">
          <button type="button" disabled={blocked} onClick={() => onPick({ targetDie: i })}>
            {theirs ? "Clash" : "Attack"}
          </button>
          {canUnopposed && (
            <button type="button" onClick={() => onPick({ targetDie: i, unopposed: true })} title={`Hits One-Sided on ${gm ? `${you}'s` : "your"} turn without a Clash`}>
              Unopposed
            </button>
          )}
          {offensive && theirs && !isMassAttack(theirs.type) && !blocked && (
            <button type="button" className="resolve-now" onClick={() => onPick({ targetDie: i, resolveNow: true })} title="Offensive Weapon: resolve this Clash right away instead of waiting for your next turn">
              Clash now
            </button>
          )}
        </div>
      </div>
    );
  };
  const dice = Math.max(1, count);
  return (
    <Overlay title={`Use ${page.name || "Page"} on ${target?.name ?? "target"}`} onClose={onClose}>
      {guarding && <p className="muted small">Defensive Weapon: {target?.name} is out of range, but you can Clash with their Page aimed at an ally within your range.</p>}
      <p className="muted small">
        {dice > 1 ? `${target?.name} has ${dice} Speed Dice. Pick the one to target.` : `Target ${target?.name}'s Speed Die.`}
      </p>
      <ul className="plain dice-list">
        {Array.from({ length: dice }, (_, i) => (
          <li key={i}>{dieCard(i, `Speed Die ${i + 1}`)}</li>
        ))}
      </ul>
    </Overlay>
  );
}
