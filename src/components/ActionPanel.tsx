import type { Page } from "../../shared/character.ts";
import { canAttackUnopposed, pinnedBy, validTargets } from "../../shared/engine.ts";
import { isMassAttack, moveCost, pageRange } from "../../shared/ruleset.ts";
import type { Card, PageSource, TableAction, TableState, Token } from "../../shared/types.ts";
import { PageSummary } from "./PageSummary.tsx";

export const PHASE_LABELS = {
  resolve: "Resolving Pages",
  upkeep: "Upkeep",
  actions: "Combat Actions",
  endstep: "Endstep",
} as const;

interface Props {
  table: TableState;
  /** The character acting: the active combatant. */
  token: Token;
  /** Whether this screen may act for them right now. */
  canAct: boolean;
  send: (a: TableAction) => void;
}

/** One playable Page: tap to pick it, then pick targets here or on the board. */
function PageButton({
  page,
  selected,
  affordable,
  disabled,
  onPick,
}: {
  page: Page;
  selected: boolean;
  affordable: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className={"card" + (selected ? " selected" : "") + (affordable ? "" : " unaffordable")} disabled={disabled} onClick={onPick}>
      <PageSummary page={page} />
      {page.effect && <span className="muted small card-effect">{page.effect}</span>}
    </button>
  );
}

/**
 * Combat Actions for whoever's turn it is: use a Page from the hand or Auxiliary Deck, pick
 * targets, and end the turn. The GM uses this for enemies too.
 */
export function ActionPanel({ table, token, canAct, send }: Props) {
  const c = table.combat!;
  const actions = c.phase === "actions";
  const live = canAct && actions;
  const deck = c.decks[token.id];
  const aim = c.aim?.tokenId === token.id ? c.aim : undefined;
  const light = token.resources.light;
  const pageOf = (card: Card) => c.pages[card.pageId];
  const aimedPage = aim && c.pages[aim.pageId];
  const targets = aimedPage ? validTargets(table, token, aimedPage) : [];
  const mass = aimedPage && isMassAttack(aimedPage.type);
  // A Defensive Weapon's Page can target someone out of range, but only to Clash.
  const inRange = (t: Token) => !!aimedPage && moveCost(token, t) <= pageRange(aimedPage);
  const pinned = pinnedBy(table, token);
  const mySlots = c.slots.filter((s) => s.ownerId === token.id);
  const counters = c.counters[token.id] ?? [];
  const pick = (source: PageSource, card: Card) =>
    aim?.cardId === card.id ? send({ type: "clearAim" }) : send({ type: "aim", source, cardId: card.id });

  return (
    <div className="action-panel">
      <div className="row-between">
        <strong>{PHASE_LABELS[c.phase]}</strong>
        <span className="muted small">
          {light} Light · {c.movementLeft} Movement
        </span>
      </div>

      {deck && (
        <>
          <h4>
            Hand <span className="muted small">· draw {deck.draw.length} · discard {deck.discard.length}</span>
          </h4>
          <div className="hand">
            {deck.hand.length === 0 && <p className="muted small">No Pages in hand.</p>}
            {deck.hand.map((card) => (
              <PageButton
                key={card.id}
                page={pageOf(card)}
                selected={aim?.cardId === card.id}
                affordable={pageOf(card).cost <= light}
                disabled={!live}
                onPick={() => pick("hand", card)}
              />
            ))}
          </div>
          {deck.aux.length > 0 && (
            <>
              <h4>Auxiliary Deck</h4>
              <div className="hand">
                {deck.aux.map((card) => (
                  <PageButton
                    key={card.id}
                    page={pageOf(card)}
                    selected={aim?.cardId === card.id}
                    affordable={pageOf(card).cost <= light}
                    disabled={!live}
                    onPick={() => pick("aux", card)}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {!deck && <p className="muted small">{token.name} has no deck in this combat.</p>}

      {aim && aimedPage && live && (
        <div className="aim-box">
          <strong>
            {aimedPage.name}: {mass ? "pick targets" : "pick a target"}
          </strong>
          <span className="muted small">Tap one here, or tap a lit token on the board.</span>
          <div className="row wrap">
            {targets.length === 0 && <span className="muted small">No one in range ({aimedPage.type}, {pageRange(aimedPage)} tiles).</span>}
            {targets.map((t) => (
              <span key={t.id} className="aim-target">
                <button
                  type="button"
                  className={aim.targets.includes(t.id) ? "picked" : ""}
                  onClick={() => send(mass ? { type: "aimTarget", tokenId: t.id } : { type: "slot", targets: [t.id] })}
                >
                  {t.name}
                </button>
                {/* Unopposed: a One-Sided attack, unless their Page is aimed at this character (then it must Clash). */}
                {!mass && inRange(t) && canAttackUnopposed(table, token, aimedPage, t.id) && (
                  <button type="button" className="unopposed" title={`Attack ${t.name} without clashing with their Page`} onClick={() => send({ type: "slot", targets: [t.id], unopposed: true })}>
                    Unopposed
                  </button>
                )}
              </span>
            ))}
          </div>
          {/* Cancel first: the Use button's label grows with the count, and nothing sits after it to be pushed. */}
          <div className="row">
            <button type="button" onClick={() => send({ type: "clearAim" })}>
              Cancel
            </button>
            {mass && (
              <button type="button" className="big-button" disabled={aim.targets.length === 0} onClick={() => send({ type: "slot" })}>
                Use on {aim.targets.length} target{aim.targets.length === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </div>
      )}

      {mySlots.length > 0 && (
        <div>
          <h4>Slotted (resolve at the start of {token.name}'s next turn)</h4>
          <ul className="plain slot-list">
            {mySlots.map((s) => (
              <li key={s.id}>
                <strong>{c.pages[s.pageId]?.name}</strong> → {s.targets.map((t) => table.tokens[t.tokenId]?.name).join(", ")}
                {s.clashWith && <span className="clash-tag">Clash</span>}
                {s.cover && <span className="clash-tag cover-tag">{s.cover === "full" ? "Full Cover" : "Partial Cover"}</span>}
                {s.ammo && <span className="muted small"> · {s.ammo}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {counters.length > 0 && (
        <p className="muted small">
          Counter Dice ready: {counters.map((x) => `${x.die.kind} 1d${x.die.sides}+${x.die.basePower}`).join(", ")}
        </p>
      )}

      {live && (
        <div className="row wrap">
          <button type="button" className="big-button" onClick={() => send({ type: "endTurn" })}>
            End turn
          </button>
        </div>
      )}
      {pinned && <p className="muted small">{token.name} is targeted by {pinned.name}'s attack and can't move.</p>}
    </div>
  );
}

/** A player's hand when it isn't their turn (hands are public to the party). */
export function HandPreview({ table, tokenId }: { table: TableState; tokenId: string }) {
  const c = table.combat;
  const deck = c?.decks[tokenId];
  if (!c || !deck) return null;
  return (
    <div className="hand compact">
      {deck.hand.map((card) => (
        <div key={card.id} className="card static">
          <PageSummary page={c.pages[card.pageId]} />
        </div>
      ))}
      {deck.hand.length === 0 && <span className="muted small">Empty hand</span>}
    </div>
  );
}
