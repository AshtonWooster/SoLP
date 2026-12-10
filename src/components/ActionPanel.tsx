import { useState } from "react";
import type { Page } from "../../shared/character.ts";
import { egoLocked, pinnedBy, validTargets, weaponDown } from "../../shared/engine.ts";
import { asThrown, canThrow, isMassAttack, pageRange, usableItems, usesLeft } from "../../shared/ruleset.ts";
import type { Card, PageSource, TableAction, TableState, Token } from "../../shared/types.ts";
import { PageSummary } from "./PageSummary.tsx";
import { SpeedDiceRows } from "./player/CombatViews.tsx";
import { PvCard } from "./player/LorCard.tsx";
import { PageView } from "./player/PageView.tsx";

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
  /** Picks a single-target Page's target; the GM screen asks Clash or Unopposed first when the target has a Page slotted. */
  onTarget?: (tokenId: string) => void;
}

type Category = "hand" | "ego" | "aux";
/** The same piles, in the same order, as on a player's phone. */
const CATEGORIES: { key: Category; label: string }[] = [
  { key: "hand", label: "Combat" },
  { key: "ego", label: "E.G.O." },
  { key: "aux", label: "Auxiliary" },
];

/**
 * Combat Actions for whoever's turn it is, laid out like a player's phone: their Speed Dice with
 * what's slotted on each, then their Pages as cards, sorted into Combat, E.G.O. and Auxiliary. Tap a
 * card to aim it, then pick targets here or on the board. The GM uses this for their own
 * characters; the Auxiliary tab also holds the Usable Items the character carries.
 */
export function ActionPanel({ table, token, canAct, send, onTarget }: Props) {
  const c = table.combat!;
  const actions = c.phase === "actions";
  const live = canAct && actions;
  const deck = c.decks[token.id];
  const aim = c.aim?.tokenId === token.id ? c.aim : undefined;
  const light = token.resources.light;
  const basePage = aim && c.pages[aim.pageId];
  // Throwing a Weapon: the Page as thrown (Ranged, the throw's reach).
  const aimedPage = basePage && aim.thrown && canThrow(basePage) ? asThrown(basePage) : basePage;
  const targets = aimedPage ? validTargets(table, token, aimedPage) : [];
  const onFloor = (c.thrown ?? []).filter((w) => w.tokenId === token.id);
  const mass = aimedPage && isMassAttack(aimedPage.type);
  const pinned = pinnedBy(table, token);
  const dice = c.order.find((x) => x.tokenId === token.id)?.dice ?? 0;
  const counters = c.counters[token.id] ?? [];
  const items = usableItems(token);
  const piles: Record<Category, Card[]> = { hand: deck?.hand ?? [], ego: deck?.ego ?? [], aux: deck?.aux ?? [] };
  // Only the piles this character has; Combat is always there.
  const shown = CATEGORIES.filter((x) => x.key === "hand" || piles[x.key].length > 0 || (x.key === "aux" && items.length > 0));
  const [picked, setPicked] = useState<Category>("hand");
  const category = shown.some((x) => x.key === picked) ? picked : "hand";
  const [viewing, setViewing] = useState<Page | null>(null);
  const pick = (source: PageSource, card: Card) =>
    aim?.cardId === card.id ? send({ type: "clearAim" }) : send({ type: "aim", source, cardId: card.id });
  const cards = piles[category];

  return (
    <div className="action-panel gm-actions">
      <div className="row-between">
        <strong>{PHASE_LABELS[c.phase]}</strong>
        <span className="muted small">
          {light} Light · {c.movementLeft} Movement
        </span>
      </div>

      {/* Its Speed Dice, as a player sees their own: the Page on each, its targets and their response. */}
      {dice > 0 && (
        <section className="player-slots gm-slots" aria-label={`${token.name}'s slotted Pages`}>
          <SpeedDiceRows table={table} tokenId={token.id} onOpenPage={setViewing} preview odds />
        </section>
      )}

      {deck ? (
        <>
          <div className="pb-main gm-hand">
            <div className="hand-row" role="list" aria-label={`${CATEGORIES.find((x) => x.key === category)!.label} Pages`}>
              {cards.length === 0 && (category !== "aux" || items.length === 0) && (
                <p className="muted small hand-empty">{category === "hand" ? "No Pages in hand." : "None available."}</p>
              )}
              {category === "ego" && cards.length > 0 && egoLocked(c, token.id) && <p className="muted small hand-empty">Locked. Unlock them from the token's popup.</p>}
              {cards.length === 0 && category === "aux" && items.length > 0 && <p className="muted small hand-empty">No Tools. Its Items are below.</p>}
              {cards.map((card) => {
                const p = c.pages[card.pageId];
                if (!p) return null;
                return (
                  <div role="listitem" key={card.id}>
                    <PvCard page={p} size="hand" selected={aim?.cardId === card.id} dim={p.cost > light || !!weaponDown(c, token.id, p)} onClick={() => (live ? pick(category, card) : setViewing(p))} />
                  </div>
                );
              })}
            </div>
            {shown.length > 1 && (
              <div className="pb-cats">
                {shown.map((x) => (
                  <button
                    type="button"
                    key={x.key}
                    className={"cat" + (category === x.key ? " active" : "") + (aim && piles[x.key].some((cd) => cd.id === aim.cardId) ? " has-pick" : "")}
                    aria-pressed={category === x.key}
                    onClick={() => setPicked(x.key)}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <span className="muted small">
            Draw {deck.draw.length} · Discard {deck.discard.length}
            {live ? " · Tap a Page to aim it" : " · Tap a Page to read it"}
          </span>
          {category === "aux" && items.length > 0 && (
            <div className="gm-items">
              <h4>Items</h4>
              <ul className="plain">
                {items.map((i) => (
                  <li key={i.id}>
                    <span className="gm-item-text">
                      <span>
                        <strong>{i.name || "Unnamed item"}</strong>
                        {usesLeft(i) && <span className="muted small"> · {usesLeft(i)}</span>}
                      </span>
                      {i.description && <span className="muted small item-desc">{i.description}</span>}
                    </span>
                    <button
                      type="button"
                      disabled={!live}
                      title={live ? `${token.name} uses ${i.name || "it"}` : "During its Combat Actions"}
                      onClick={() => send({ type: "useItem", itemId: i.id, tokenId: token.id })}
                    >
                      Use
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="muted small">{token.name} has no deck in this combat.</p>
      )}

      {aim && aimedPage && live && (
        <div className="aim-box">
          <div className="row-between">
            <strong>
              {aimedPage.name}: {mass ? "pick targets" : "pick a target"}
            </strong>
            <button type="button" className="chip" onClick={() => setViewing(aimedPage)}>
              Details
            </button>
          </div>
          <PageSummary page={aimedPage} />
          {c.nonLethalBlows && aimedPage.type !== "instant" && (
            <label className="row small" title="Every die rolls with disadvantage; an NPC brought to 0 Health is knocked Unconscious instead of killed.">
              <input type="checkbox" checked={!!aim.nonLethal} onChange={(e) => send({ type: "aimNonLethal", on: e.target.checked })} /> Non-Lethal Blow
            </label>
          )}
          {basePage && canThrow(basePage) && !isMassAttack(basePage.type) && (
            <label className="row small" title={`Ranged, ${basePage.throwRange} tiles, every die with disadvantage. The ${basePage.weaponName ?? "Weapon"} lands next to the target, and its Pages can't be used until it's picked up.`}>
              <input type="checkbox" checked={!!aim.thrown} onChange={(e) => send({ type: "aimThrow", on: e.target.checked })} /> Throw the {basePage.weaponName ?? "Weapon"} ({basePage.throwRange} tiles)
            </label>
          )}
          <span className="muted small">Tap one here, or tap a lit token on the board.</span>
          <div className="row wrap">
            {targets.length === 0 && <span className="muted small">No one in range ({aimedPage.type}, {pageRange(aimedPage)} tiles).</span>}
            {targets.map((t) => (
              <span key={t.id} className="aim-target">
                <button
                  type="button"
                  className={aim.targets.includes(t.id) ? "picked" : ""}
                  onClick={() => (mass ? send({ type: "aimTarget", tokenId: t.id }) : onTarget ? onTarget(t.id) : send({ type: "slot", targets: [t.id] }))}
                >
                  {t.name}
                </button>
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

      {counters.length > 0 && (
        <p className="muted small">
          Counter Dice ready: {counters.map((x) => `${x.die.kind} 1d${x.die.sides}+${x.die.basePower}`).join(", ")}
        </p>
      )}

      {onFloor.length > 0 && (
        <ul className="plain thrown-list" aria-label="Thrown Weapons">
          {onFloor.map((w) => {
            const near = Math.max(Math.abs(token.x - w.x), Math.abs(token.y - w.y)) <= 1;
            return (
              <li key={w.weaponId} className="row-between small">
                <span>
                  <strong>{w.name}</strong> <span className="muted">is on the floor at ({w.x + 1}, {w.y + 1})</span>
                </span>
                <button type="button" disabled={!live || !near} title={near ? "Free, on your turn" : "Stand next to it first"} onClick={() => send({ type: "pickUpWeapon", weaponId: w.weaponId })}>
                  Pick up
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {live && (
        <div className="row wrap">
          <button type="button" className="big-button" onClick={() => send({ type: "endTurn" })}>
            End turn
          </button>
        </div>
      )}
      {pinned && <p className="muted small">{token.name} is targeted by {pinned.name}'s attack and can't move.</p>}
      {viewing && <PageView page={viewing} onClose={() => setViewing(null)} />}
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
