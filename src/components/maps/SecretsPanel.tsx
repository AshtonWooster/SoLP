// The GM screen's Secrets menu: the searchable things, handouts, traps, levers and portals on the map
// the players are on, its secret, locked and breakable doors and walls, and characters who have come
// near something hidden they might notice (shared/mapThings.ts). Everything here is worked out from
// the table on this screen; nothing is stored.
import { Eye, EyeOff, Hammer, KeyRound, Lock, LockOpen, Sparkles } from "lucide-react";
import { useState } from "react";
import { noticeChecks, THING_KINDS, thingVerb, type NoticeCheck } from "../../../shared/mapThings.ts";
import type { MapItem, TableAction, TableState } from "../../../shared/types.ts";
import type { Wall } from "../../../shared/walls.ts";

type Act = (a: TableAction) => boolean;

/** Notice prompts the GM waved off, for as long as this screen is open. */
const ignored = new Set<string>();
const checkKey = (c: NoticeCheck) => `${c.token.id}:${c.itemId ?? c.wallId}`;

/** Waves a notice prompt off for as long as this screen is open (the Secrets menu and the "Needs you" tray share it). */
export function ignoreNoticeCheck(c: { token: { id: string }; itemId?: string; wallId?: string }): void {
  ignored.add(`${c.token.id}:${c.itemId ?? c.wallId}`);
}

/** Notice prompts the GM hasn't waved off: the count on the menu's badge. */
export function openNoticeChecks(table: TableState): NoticeCheck[] {
  return noticeChecks(table).filter((c) => !ignored.has(checkKey(c)));
}

function Damage({ label, onHit }: { label: string; onHit: (amount: number) => void }) {
  const [amount, setAmount] = useState(5);
  return (
    <span className="row thing-damage">
      <input type="number" min={1} max={999} value={amount} aria-label={`Damage to ${label}`} onChange={(e) => setAmount(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
      <button onClick={() => onHit(amount)} title={`Deal ${amount} damage to ${label}`}>
        <Hammer aria-hidden="true" /> Hit
      </button>
    </span>
  );
}

const kindLabel = (i: MapItem) => THING_KINDS.find((k) => k.key === i.thing?.kind)?.label ?? (i.hp ? "Breakable" : `Noticed on Insight ${i.notice}`);
const doorAt = (w: Wall) => `${Math.round(Math.min(w.x1, w.x2))}, ${Math.round(Math.min(w.y1, w.y2))}`;

export function SecretsMenu({ table, act, selectedId, playersUse }: { table: TableState; act: Act; selectedId?: string | null; playersUse: boolean }) {
  const [, redraw] = useState(0);
  const checks = openNoticeChecks(table);
  const things = (table.map.items ?? []).filter((i) => i.thing || i.hp || (i.hidden && i.notice));
  const walls = (table.map.walls ?? []).filter((w) => w.secret || w.locked || w.hp);
  const chosen = selectedId ? table.tokens[selectedId] : undefined;
  const mapId = table.map.id;
  return (
    <div className="secrets-menu">
      {checks.length > 0 && (
        <section>
          <h4>
            <Sparkles aria-hidden="true" /> Might notice
          </h4>
          <ul className="secrets-list">
            {checks.map((c) => (
              <li key={checkKey(c)}>
                <span>
                  <strong>{c.token.name}</strong> is near {c.label} <span className="muted small">(Insight {c.need})</span>
                </span>
                <span className="row">
                  <button onClick={() => act({ type: "noticeRoll", tokenId: c.token.id, ...(c.wallId ? { wallId: c.wallId } : { itemId: c.itemId }) })} title="Roll Insight for them: on a pass it's revealed and they're told">
                    Roll Insight
                  </button>
                  <button onClick={() => act({ type: "revealThing", ...(c.wallId ? { wallId: c.wallId } : { itemId: c.itemId }) })}>Reveal</button>
                  <button className="link" onClick={() => (ignored.add(checkKey(c)), redraw((n) => n + 1))}>
                    Ignore
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h4>On this map</h4>
        {!things.length && !walls.length && (
          <p className="muted small">Nothing yet. In the Map editor, pick an asset or pin and choose what players can do with it under Use, or draw secret doors and use the walls' Change tool to lock doors or make walls breakable.</p>
        )}
        <ul className="secrets-list">
          {things.map((i) => (
            <li key={i.id} className={i.hidden ? "is-hidden" : ""}>
              <span>
                <strong>{i.name || (i.kind === "pin" ? "Pin" : "Asset")}</strong> <span className="muted small">{kindLabel(i)}{i.thing?.done ? (i.thing.kind === "lever" ? ", pulled" : i.thing.kind === "trap" ? ", spent" : i.thing.kind === "search" ? ", searched" : "") : ""}{i.thing?.locked ? ", locked" : ""}{i.hidden ? ", hidden" : ""}{i.hp ? `, ${i.hp} Health` : ""}</span>
              </span>
              <span className="row wrap">
                {i.thing && !(i.thing.done && (i.thing.kind === "search" || i.thing.kind === "trap")) && (
                  <button
                    onClick={() => act({ type: "useThing", itemId: i.id, ...(chosen ? { tokenId: chosen.id } : {}) })}
                    title={
                      i.thing.kind === "portal" || i.thing.kind === "trap"
                        ? `On ${chosen ? chosen.name : "the characters beside it (or click a token first)"}`
                        : chosen?.ownerId
                          ? `For ${chosen.name}`
                          : "For the players beside it (everyone if no one is)"
                    }
                  >
                    {i.thing.kind === "trap" ? "Set off" : thingVerb(i.thing.kind)}
                  </button>
                )}
                {i.thing?.kind === "search" && (
                  <button className="icon" aria-label={i.thing.locked ? "Unlock" : "Lock"} title={i.thing.locked ? `Unlock it${i.thing.key ? ` (key: ${i.thing.key})` : ""}` : "Lock it"} onClick={() => act({ type: "setLocked", itemId: i.id, locked: !i.thing!.locked })}>
                    {i.thing.locked ? <LockOpen aria-hidden="true" /> : <Lock aria-hidden="true" />}
                  </button>
                )}
                {i.hidden ? (
                  <button className="icon" aria-label="Reveal" title="Show it to players" onClick={() => act({ type: "revealThing", itemId: i.id })}>
                    <Eye aria-hidden="true" />
                  </button>
                ) : (
                  <button className="icon" aria-label="Hide" title="Hide it from players" onClick={() => mapId && act({ type: "updateMapItem", mapId, itemId: i.id, patch: { hidden: true } })}>
                    <EyeOff aria-hidden="true" />
                  </button>
                )}
                {!!i.hp && <Damage label={i.name || "it"} onHit={(amount) => act({ type: "damageThing", itemId: i.id, amount })} />}
              </span>
            </li>
          ))}
          {walls.map((w) => (
            <li key={w.id}>
              <span>
                <strong>{w.door ? (w.secret ? "Secret door" : "Door") : "Wall"}</strong> <span className="muted small">at {doorAt(w)}{w.locked ? `, locked${w.key ? ` (key: ${w.key})` : ""}` : ""}{w.hp ? `, ${w.hp} Health` : ""}</span>
              </span>
              <span className="row wrap">
                {w.secret && <button onClick={() => act({ type: "revealThing", wallId: w.id })}>Reveal</button>}
                {w.door && (
                  <button className="icon" aria-label={w.locked ? "Unlock" : "Lock"} title={w.locked ? "Unlock it" : "Lock it (closes it)"} onClick={() => act({ type: "setLocked", wallId: w.id, locked: !w.locked })}>
                    {w.locked ? <LockOpen aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
                  </button>
                )}
                {!!w.hp && <Damage label={w.door ? "the door" : "the wall"} onHit={(amount) => act({ type: "damageThing", wallId: w.id, amount })} />}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <p className="muted small">
        {playersUse
          ? "Players use things beside their character from their phone (Game settings)."
          : "Only you set things off. Turn on \"Players use things on the map\" in Game settings to let players search, open doors and pull levers themselves."}{" "}
        Click a token first to pick who steps through a portal or sets off a trap.
      </p>
    </div>
  );
}
