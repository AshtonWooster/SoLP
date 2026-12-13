// Secrets and things to use on a map: searchable objects, handouts, traps, levers and portals (an
// asset or pin's `thing`), plus the secret and locked doors and breakable walls in shared/walls.ts.
//
// Everything rides on what the table already has. A search or a trap's save is a popup with a Story
// Roll (shared/popups.ts) carrying a `thing` the roll decides; what a search finds is handed out like
// a popup reward. A thing's details (what's inside, the total it needs, which doors a lever works)
// stay in the GM's browser: players get only what kind of thing it is (`itemForPlayers`).
//
// Players use things themselves only with the Game setting "Players use things on the map" on (off
// by default): then a player whose character stands next to a thing can search it, read it, pull it,
// step through it or try to disarm it, and open or close a door beside them. Without it only the GM
// sets things off, from the GM screen. Maps with no things behave exactly as before.
import { storyRoll, type EngineContext } from "./combat.ts";
import { ActionError, log, type Actor } from "./core.ts";
import { MAP_MAX, switchMap } from "./maps.ts";
import { newId } from "./id.ts";
import { addPopup, ANY_STAT, POPUP_STATS, POPUP_TEXT_MAX, sendPopup } from "./popups.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "./rewards.ts";
import type { GmPopup, MapInfo, MapItem, TableState, Token } from "./types.ts";
import { cleanCount, distanceToWall, KEY_NAME_MAX, MAX_NEED, MAX_THING_HP, type Wall } from "./walls.ts";

export type ThingKind = "search" | "read" | "trap" | "lever" | "portal";

export const THING_KINDS: { key: ThingKind; label: string; verb: string; hint: string }[] = [
  { key: "search", label: "Searchable", verb: "Search", hint: "A chest, shelf or body. A Story Roll finds what's inside: a note, an item, Ahn, hidden things nearby." },
  { key: "read", label: "Handout", verb: "Read", hint: "A letter, carving or mural: shows its text or picture." },
  { key: "trap", label: "Trap", verb: "Disarm", hint: "Goes off when a player's character steps on it, asking for a save." },
  { key: "lever", label: "Lever", verb: "Pull", hint: "Opens or closes the doors it's linked to, and shows hidden things." },
  { key: "portal", label: "Portal or exit", verb: "Step through", hint: "Moves whoever uses it to another spot on this map, or, as an exit to another map, takes the whole party there." },
];

export const thingVerb = (kind: ThingKind) => THING_KINDS.find((k) => k.key === kind)?.verb ?? "Use";

/** What an asset or pin does when used. Every field but `kind` is the GM's alone. */
export interface MapThing {
  kind: ThingKind;
  /** search, trap: the Story Roll asked for. */
  stat?: string;
  /** search, trap: the total that passes. Missing: a search finds it without a roll; a trap has no save. */
  need?: number;
  /** search: what the finder reads; read: the handout; trap: what happens. */
  text?: string;
  /** read: a picture to show. */
  image?: string;
  /** search: an item from the GM's item library the finder gets, and how many. */
  itemId?: string;
  itemName?: string;
  count?: number;
  /** search: Ahn the finder gets. */
  ahn?: number;
  /** search: hidden things (asset or pin ids) and secret doors (wall ids) it reveals. lever: the doors it opens and closes, and hidden things it shows. */
  links?: string[];
  /** search: locked until someone holding `key` opens it, or the GM unlocks it. */
  locked?: true;
  key?: string;
  /** trap: Health lost on a failed save (or at once, with no save). */
  damage?: number;
  /** portal: where it leads, a tile: on this map, or on `map` for an exit. */
  to?: { x: number; y: number };
  /** portal: an exit to another of the GM's maps (by id). Using it moves the whole party there, to `to`. */
  map?: string;
  /** search: found. trap: sprung or disarmed. lever: pulled (on). */
  done?: true;
}

/** What a roll on a popup decides, kept on the GM's copy of the popup (never sent to players). */
export interface ThingRoll {
  kind: "search" | "trap" | "disarm" | "notice";
  mapId: string;
  itemId?: string;
  wallId?: string;
  need: number;
  /** trap, disarm: Health lost on a failure. */
  damage?: number;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const TEXT_MAX = 2000;

/** A thing as the editor sends it, cleaned. Undefined when it isn't one. */
export function cleanThing(raw: unknown): MapThing | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const kind = THING_KINDS.find((k) => k.key === r.kind)?.key;
  if (!kind) return undefined;
  const out: MapThing = { kind };
  const text = typeof r.text === "string" ? r.text.trim().slice(0, TEXT_MAX) : "";
  if (text) out.text = text;
  if (kind === "search" || kind === "trap") {
    const stat = typeof r.stat === "string" ? r.stat.toLowerCase() : "";
    const need = cleanCount(r.need, MAX_NEED);
    if (need) {
      out.need = need;
      out.stat = stat === ANY_STAT || POPUP_STATS.some((s) => s.key === stat) ? stat : "insight";
    }
  }
  if (kind === "search") {
    if (typeof r.itemId === "string" && ID_RE.test(r.itemId)) {
      out.itemId = r.itemId;
      const name = typeof r.itemName === "string" ? r.itemName.trim().slice(0, 60) : "";
      if (name) out.itemName = name;
      out.count = cleanCount(r.count, MAX_DEAL_COUNT) ?? 1;
    }
    const ahn = cleanCount(r.ahn, MAX_AHN);
    if (ahn) out.ahn = ahn;
    if (r.locked === true) out.locked = true;
    const key = typeof r.key === "string" ? r.key.trim().slice(0, KEY_NAME_MAX) : "";
    if (key) out.key = key;
  }
  if (kind === "search" || kind === "lever") {
    const links = [...new Set((Array.isArray(r.links) ? r.links : []).filter((x): x is string => typeof x === "string" && ID_RE.test(x)))].slice(0, 20);
    if (links.length) out.links = links;
  }
  if (kind === "read" && typeof r.image === "string" && /^https?:\/\//.test(r.image)) out.image = r.image.slice(0, 2000);
  if (kind === "trap") {
    const damage = cleanCount(r.damage, MAX_THING_HP);
    if (damage) out.damage = damage;
  }
  if (kind === "portal") {
    const to = r.to as Record<string, unknown> | undefined;
    const x = Math.round(Number(to?.x));
    const y = Math.round(Number(to?.y));
    if (Number.isFinite(x) && Number.isFinite(y)) out.to = { x: Math.min(MAP_MAX - 1, Math.max(0, x)), y: Math.min(MAP_MAX - 1, Math.max(0, y)) };
    if (typeof r.map === "string" && ID_RE.test(r.map)) out.map = r.map;
  }
  if (r.done === true) out.done = true;
  return out;
}

/** The thing, notice and Health fields of an asset or pin, cleaned (for cleanItem in shared/maps.ts). */
export function cleanItemExtras(r: Record<string, unknown>, out: MapItem) {
  const thing = cleanThing(r.thing);
  if (thing) out.thing = thing;
  const notice = out.hidden ? cleanCount(r.notice, MAX_NEED) : undefined;
  if (notice) out.notice = notice;
  const hp = cleanCount(r.hp, MAX_THING_HP);
  if (hp) out.hp = hp;
}

/** An asset or pin as players get it: what kind of thing it is (and whether it's spent), nothing more. */
export function itemForPlayers(i: MapItem): MapItem {
  if (!i.thing && !i.notice && !i.hp) return i;
  const { thing, notice: _n, hp: _h, ...rest } = i;
  const out: MapItem = rest;
  if (thing && thing.kind !== "trap") out.thing = { kind: thing.kind, ...(thing.done ? { done: true } : {}), ...(thing.locked ? { locked: true } : {}) };
  // A trap players can see (found, or never hidden) can be disarmed until it's spent.
  if (thing?.kind === "trap") out.thing = { kind: "trap", ...(thing.done ? { done: true } : {}) };
  return out;
}

// ---- Who's near what ----

/** The box an asset covers, or the point a pin marks, in tiles. */
function boxOf(i: MapItem) {
  return i.kind === "image" ? { x: i.x, y: i.y, w: i.w ?? 1, h: i.h ?? 1 } : { x: i.x, y: i.y, w: 0, h: 0 };
}

/** Tiles between a token's tile and a thing (0 when they touch or overlap). */
export function gapTo(i: MapItem, t: Pick<Token, "x" | "y">): number {
  const b = boxOf(i);
  const gx = Math.max(0, b.x - (t.x + 1), t.x - (b.x + b.w));
  const gy = Math.max(0, b.y - (t.y + 1), t.y - (b.y + b.h));
  return Math.max(gx, gy);
}

/** Whether a character can reach a thing: on it, or on a tile beside it. */
export function canReach(i: MapItem, t: Pick<Token, "x" | "y">): boolean {
  return gapTo(i, t) < 1;
}

/** Whether a character stands beside a door or wall. */
export function besideWall(w: Wall, t: Pick<Token, "x" | "y">): boolean {
  return distanceToWall(w, { x: t.x + 0.5, y: t.y + 0.5 }) <= 1.5;
}

/** Whether a token stands on a thing (a trap goes off). */
export function standsOn(i: MapItem, t: Pick<Token, "x" | "y">): boolean {
  if (i.kind === "pin") return Math.floor(i.x) === t.x && Math.floor(i.y) === t.y;
  const b = boxOf(i);
  return t.x + 1 > b.x && t.x < b.x + b.w && t.y + 1 > b.y && t.y < b.y + b.h;
}

/** How near (in tiles) a character must come for a hidden thing to be noticed. */
export const NOTICE_RANGE = 2;

export interface NoticeCheck {
  token: Token;
  itemId?: string;
  wallId?: string;
  label: string;
  need: number;
}

/**
 * Hidden things with a notice total that a player's character is near now: the GM screen offers to
 * roll Insight for each. Worked out on the GM's screen, so it costs nothing to keep.
 */
export function noticeChecks(table: TableState): NoticeCheck[] {
  const out: NoticeCheck[] = [];
  const party = Object.values(table.tokens).filter((t) => t.side === "player" && t.ownerId && !t.hidden);
  for (const t of party) {
    for (const i of table.map.items ?? []) {
      if (i.hidden && i.notice && gapTo(i, t) < NOTICE_RANGE) out.push({ token: t, itemId: i.id, label: i.name || (i.kind === "pin" ? "a hidden pin" : "a hidden object"), need: i.notice });
    }
    for (const w of table.map.walls ?? []) {
      if (w.secret && w.notice && distanceToWall(w, { x: t.x + 0.5, y: t.y + 0.5 }) <= NOTICE_RANGE + 0.5) out.push({ token: t, wallId: w.id, label: "a secret door", need: w.notice });
    }
  }
  return out;
}

// ---- Actions ----

/** The Game setting "Players use things on the map". */
function playersMayUse(ctx: EngineContext | undefined) {
  if (ctx?.playersUseMap?.() !== true) throw new ActionError("Ask your GM: players can't use things on the map in this game.");
}

function itemOn(map: MapInfo, id: unknown): MapItem {
  const i = map.items?.find((x) => x.id === String(id ?? ""));
  if (!i) throw new ActionError("That isn't on the map any more.");
  return i;
}

function wallOn(map: MapInfo, id: unknown): Wall {
  const w = map.walls?.find((x) => x.id === String(id ?? ""));
  if (!w) throw new ActionError("That door isn't on the map any more.");
  return w;
}

const nameOf = (i: MapItem) => i.name || (i.thing?.kind === "trap" ? "a trap" : i.thing?.kind === "lever" ? "a lever" : i.thing?.kind === "portal" ? "a portal" : "it");

/** The player's own character on this map. */
function myToken(table: TableState, actor: Actor): Token {
  const t = Object.values(table.tokens).find((x) => x.ownerId === actor.uid);
  if (!t) throw new ActionError("You need a character on the map.");
  return t;
}

/** Players (user ids) whose characters stand near a thing. */
function playersNear(table: TableState, i: MapItem): string[] {
  return Object.values(table.tokens)
    .filter((t) => t.side === "player" && t.ownerId && canReach(i, t))
    .map((t) => t.ownerId!);
}

/** Whether a player holds an item with this name (the key). */
function holdsKey(uid: string, key: string | undefined, ctx: EngineContext | undefined): string | undefined {
  if (!key) return undefined;
  const want = key.trim().toLowerCase();
  const item = ctx?.sheets?.sheet(uid)?.inventory.items.find((x) => x.name.trim().toLowerCase() === want);
  return item?.name;
}

/** Reveals hidden things and secret doors by id. Returns whether any changed. */
function reveal(map: MapInfo, ids: string[] | undefined): boolean {
  let changed = false;
  for (const id of ids ?? []) {
    const i = map.items?.find((x) => x.id === id);
    if (i?.hidden) {
      delete i.hidden;
      delete i.notice;
      changed = true;
    }
    const w = map.walls?.find((x) => x.id === id);
    if (w?.secret) {
      delete w.secret;
      delete w.notice;
      changed = true;
    }
  }
  return changed;
}

function hurt(table: TableState, token: Token | undefined, damage: number | undefined, what: string) {
  if (!token || !damage) return;
  const r = token.resources;
  r.hp = Math.max(0, r.hp - damage);
  if (r.hp <= 0) token.status = { ...token.status, knockedOut: true };
  log(table, `${token.name} takes ${damage} damage from ${what}.`);
}

/** A search's contents go to `to` (user ids): what it says, its item and Ahn, and anything it reveals. */
function found(table: TableState, i: MapItem, to: string[], ctx: EngineContext | undefined, by: string) {
  const t = i.thing!;
  t.done = true;
  reveal(table.map, t.links);
  log(table, `${by} searched ${nameOf(i)} and found something.`);
  const reward = t.itemId || t.ahn;
  if (!t.text && !reward) return;
  sendPopup(
    table,
    {
      type: "sendPopup",
      title: `Found: ${i.name || "something"}`.slice(0, 80),
      text: (t.text ?? "").slice(0, POPUP_TEXT_MAX),
      ...(reward ? { deal: { kind: "reward", when: "now", ...(t.itemId ? { itemId: t.itemId, itemName: t.itemName, count: t.count ?? 1 } : {}), ...(t.ahn ? { ahn: t.ahn } : {}) } } : {}),
      ...(to.length ? { to } : {}),
    },
    ctx,
  );
}

/** A Story Roll popup that a map thing's outcome hangs on. */
function rollPopup(table: TableState, title: string, text: string, stat: string, to: string[], thing: ThingRoll): GmPopup {
  return addPopup(table, {
    id: newId(),
    title: title.slice(0, 80),
    ...(text ? { text: text.slice(0, POPUP_TEXT_MAX) } : {}),
    roll: { stat },
    ...(to.length ? { to } : {}),
    thing,
    sentAt: Date.now(),
  });
}

/** A trap goes off under `token`: it's spent and shown, and its save (or its damage) follows. */
function spring(table: TableState, i: MapItem, token: Token, mapId: string) {
  const t = i.thing!;
  t.done = true;
  delete i.hidden;
  delete i.notice;
  log(table, `${token.name} set off ${nameOf(i)}!`);
  if (t.need && t.stat && token.ownerId) {
    rollPopup(table, `Trap! ${i.name ?? ""}`.trim(), t.text ?? "", t.stat, [token.ownerId], { kind: "trap", mapId, itemId: i.id, need: t.need, ...(t.damage ? { damage: t.damage } : {}) });
  } else {
    if (t.text && token.ownerId) addPopup(table, { id: newId(), title: `Trap! ${i.name ?? ""}`.trim().slice(0, 80), text: t.text.slice(0, POPUP_TEXT_MAX), to: [token.ownerId], sentAt: Date.now() });
    hurt(table, token, t.damage, nameOf(i));
  }
}

/** After a token moves: armed traps under a player's character go off. Returns whether any did. */
export function springTraps(table: TableState, token: Token): boolean {
  if (token.side !== "player") return false;
  let any = false;
  for (const i of table.map.items ?? []) {
    if (i.thing?.kind === "trap" && !i.thing.done && standsOn(i, token)) {
      spring(table, i, token, table.map.id ?? "");
      any = true;
    }
  }
  return any;
}

/**
 * Someone uses a thing on the map that the players are on. A player uses one beside their own
 * character (with the Game setting on); the GM uses any, for the players beside it (or everyone).
 * `tokenId`: the GM's pick of who steps through a portal or sets off a trap.
 */
export function useThing(table: TableState, actor: Actor, a: { itemId?: unknown; tokenId?: unknown }, ctx?: EngineContext): boolean {
  const map = table.map;
  const mapId = map.id ?? "";
  const i = itemOn(map, a.itemId);
  const t = i.thing;
  if (!t) throw new ActionError("There's nothing to do with that.");
  const gm = actor.role === "gm";
  let me: Token | undefined;
  if (!gm) {
    playersMayUse(ctx);
    me = myToken(table, actor);
    if (i.hidden) throw new ActionError("That isn't on the map any more.");
    if (!canReach(i, me)) throw new ActionError(`${me.name} needs to be next to it.`);
  }
  const chosen = gm && a.tokenId ? table.tokens[String(a.tokenId)] : undefined;
  const who = me ?? chosen;
  const to = me ? [actor.uid] : chosen?.ownerId ? [chosen.ownerId] : playersNear(table, i);
  const by = who?.name ?? "The GM";
  switch (t.kind) {
    case "read": {
      if (!t.text && !t.image) throw new ActionError("There's nothing written on it.");
      sendPopup(table, { type: "sendPopup", title: (i.name || "A note").slice(0, 80), text: t.text ?? "", ...(t.image ? { image: t.image } : {}), ...(to.length ? { to } : {}) }, ctx);
      if (!gm) log(table, `${by} reads ${nameOf(i)}.`);
      return true;
    }
    case "search": {
      if (t.done) throw new ActionError(`${i.name || "It"} has been searched already.`);
      if (t.locked) {
        const key = gm ? undefined : holdsKey(actor.uid, t.key, ctx);
        if (!key) throw new ActionError(gm ? "It's locked. Unlock it first, in the Map editor or Secrets." : "It's locked.");
        delete t.locked;
        log(table, `${by} unlocked ${nameOf(i)} with the ${key}.`);
      }
      if (t.need && t.stat) {
        rollPopup(table, `Search: ${i.name || "something"}`, "", t.stat, to, { kind: "search", mapId, itemId: i.id, need: t.need });
        log(table, `${by} searches ${nameOf(i)}.`);
      } else found(table, i, to, ctx, by);
      return true;
    }
    case "lever": {
      const on = !t.done;
      if (on) t.done = true;
      else delete t.done;
      for (const id of t.links ?? []) {
        const w = map.walls?.find((x) => x.id === id);
        if (!w?.door) continue;
        if (on) {
          w.open = true;
          delete w.secret;
          delete w.notice;
          delete w.locked;
        } else delete w.open;
      }
      if (on) reveal(map, t.links);
      log(table, `${by} pulled ${nameOf(i)}.`);
      return true;
    }
    case "portal": {
      if (t.map && t.map !== mapId) {
        // An exit: the whole party goes to the other map, like the GM moving them there.
        const dest = table.maps?.[t.map];
        if (!dest) throw new ActionError(gm ? "This exit leads to a map that was deleted. Pick another in the Map editor." : "That way is blocked.");
        if (table.combat) throw new ActionError("Finish the fight before leaving.");
        switchMap(table, t.map, t.to);
        log(table, `${me ? `${me.name} led the party` : "The party"} went through ${nameOf(i)} to ${table.map.name}.`);
        return true;
      }
      if (!t.to) throw new ActionError("This portal leads nowhere yet. Set where it goes in the Map editor.");
      if (!who) throw new ActionError("Pick the token that steps through first.");
      who.x = Math.min(map.width - 1, Math.max(0, t.to.x));
      who.y = Math.min(map.height - 1, Math.max(0, t.to.y));
      log(table, `${who.name} stepped through ${nameOf(i)}.`);
      springTraps(table, who);
      return true;
    }
    case "trap": {
      if (t.done) throw new ActionError("It's already been set off.");
      if (gm) {
        // The GM sets it off on whoever is picked, or everyone standing beside it.
        const hit = chosen ? [chosen] : Object.values(table.tokens).filter((x) => x.side === "player" && canReach(i, x));
        if (!hit.length) throw new ActionError("No one is next to it. Pick a token first.");
        for (const x of hit) spring(table, i, x, mapId);
        return true;
      }
      // A player who can see a trap tries to disarm it: a failed roll sets it off.
      if (!t.need || !t.stat) {
        t.done = true;
        log(table, `${by} disarmed ${nameOf(i)}.`);
        return true;
      }
      rollPopup(table, `Disarm: ${i.name || "the trap"}`, "", t.stat, [actor.uid], { kind: "disarm", mapId, itemId: i.id, need: t.need, ...(t.damage ? { damage: t.damage } : {}) });
      log(table, `${by} tries to disarm ${nameOf(i)}.`);
      return true;
    }
  }
}

/** A Story Roll on a popup was made: the search, trap, disarm or notice it decides plays out. */
export function thingRolled(table: TableState, p: GmPopup, uid: string, total: number, ctx?: EngineContext) {
  const r = p.thing;
  if (!r || r.mapId !== (table.map.id ?? "")) return; // the party has left that map
  const pass = total >= r.need;
  const token = Object.values(table.tokens).find((t) => t.ownerId === uid);
  const name = token?.name ?? "Someone";
  const i = r.itemId ? table.map.items?.find((x) => x.id === r.itemId) : undefined;
  switch (r.kind) {
    case "search":
      if (!i?.thing || i.thing.done) return;
      if (pass) found(table, i, [uid], ctx, name);
      else log(table, `${name} found nothing.`);
      return;
    case "trap":
      if (pass) log(table, `${name} avoided the trap.`);
      else hurt(table, token, r.damage, i ? nameOf(i) : "the trap");
      return;
    case "disarm":
      if (!i?.thing || i.thing.done) return;
      i.thing.done = true;
      if (pass) log(table, `${name} disarmed ${nameOf(i)}.`);
      else {
        log(table, `${name} set off ${nameOf(i)}!`);
        hurt(table, token, r.damage, nameOf(i));
      }
      return;
    case "notice":
      if (!pass) return;
      if (reveal(table.map, [r.itemId ?? r.wallId ?? ""])) {
        const what = r.wallId ? "a secret door" : i?.name || "something hidden";
        addPopup(table, { id: newId(), title: "You notice something", text: `${name} notices ${what}.`, to: [uid], sentAt: Date.now() });
        log(table, `${name} noticed ${what}.`);
      }
      return;
  }
}

/**
 * The GM rolls Insight for a character near a hidden thing (Passive notice on the GM screen). On a
 * pass it's revealed and that player is told; on a miss nothing shows.
 */
export function noticeRoll(table: TableState, actor: Actor, a: { tokenId?: unknown; itemId?: unknown; wallId?: unknown }, ctx?: EngineContext): number {
  const token = table.tokens[String(a.tokenId ?? "")];
  if (!token) throw new ActionError("Token not found.");
  const need = a.wallId ? wallOn(table.map, a.wallId).notice : itemOn(table.map, a.itemId).notice;
  if (!need) throw new ActionError("That has already been found.");
  const total = storyRoll(table, actor, token, "insight", ctx);
  const p = { thing: { kind: "notice", mapId: table.map.id ?? "", need, ...(a.wallId ? { wallId: String(a.wallId) } : { itemId: String(a.itemId) }) } } as GmPopup;
  if (token.ownerId) thingRolled(table, p, token.ownerId, total, ctx);
  else if (total >= need) reveal(table.map, [String(a.wallId ?? a.itemId)]);
  return total;
}

/** The GM reveals a hidden thing or secret door by hand. Returns false if it wasn't hidden. */
export function revealThing(table: TableState, a: { itemId?: unknown; wallId?: unknown }): boolean {
  const id = String(a.wallId ?? a.itemId ?? "");
  if (!reveal(table.map, [id])) return false;
  log(table, a.wallId ? "GM revealed a secret door." : "GM revealed something hidden.");
  return true;
}

/** The GM unlocks (or locks) a door or a searchable thing. */
export function setLocked(table: TableState, a: { itemId?: unknown; wallId?: unknown; locked?: unknown }): boolean {
  const locked = a.locked === true;
  if (a.wallId) {
    const w = wallOn(table.map, a.wallId);
    if (!w.door) throw new ActionError("Only doors lock.");
    if (!!w.locked === locked) return false;
    if (locked) {
      w.locked = true;
      delete w.open;
    } else delete w.locked;
    return true;
  }
  const t = itemOn(table.map, a.itemId).thing;
  if (t?.kind !== "search") throw new ActionError("Only searchable things lock.");
  if (!!t.locked === locked) return false;
  if (locked) t.locked = true;
  else delete t.locked;
  return true;
}

/**
 * The GM damages a breakable wall, door or object. At 0 Health it's gone: a wall opens the way, and
 * a searchable object spills what's in it to the players beside it.
 */
export function damageThing(table: TableState, a: { itemId?: unknown; wallId?: unknown; amount?: unknown }, ctx?: EngineContext): boolean {
  const amount = cleanCount(a.amount, MAX_THING_HP);
  if (!amount) throw new ActionError("How much damage?");
  const map = table.map;
  if (a.wallId) {
    const w = wallOn(map, a.wallId);
    if (!w.hp) throw new ActionError("That wall can't be broken.");
    w.hp -= amount;
    if (w.hp <= 0) {
      map.walls = map.walls!.filter((x) => x.id !== w.id);
      if (!map.walls.length) delete map.walls;
      log(table, w.door ? "A door was smashed open." : "A wall was broken through.");
    }
    return true;
  }
  const i = itemOn(map, a.itemId);
  if (!i.hp) throw new ActionError("That can't be broken.");
  i.hp -= amount;
  if (i.hp <= 0) {
    map.items = map.items!.filter((x) => x.id !== i.id);
    log(table, `${i.name || "Something"} broke.`);
    if (i.thing?.kind === "search" && !i.thing.done) found(table, i, playersNear(table, i), ctx, "The party");
  }
  return true;
}

/**
 * A player opens or closes a door beside their character (with the Game setting on). A locked door
 * opens for someone holding its key; a secret door can't be opened until it's found.
 */
export function playerSetDoor(table: TableState, actor: Actor, a: { wallId?: unknown; open?: unknown }, ctx?: EngineContext): boolean {
  // Without the setting, doors are the GM's, as they always were.
  if (ctx?.playersUseMap?.() !== true) throw new ActionError("GM only.");
  const me = myToken(table, actor);
  const w = table.map.walls?.find((x) => x.id === String(a.wallId ?? ""));
  if (!w?.door || w.secret) throw new ActionError("That door isn't on the map any more.");
  if (!besideWall(w, me)) throw new ActionError(`${me.name} needs to be next to the door.`);
  const open = a.open === true;
  if (!!w.open === open) return false;
  if (open && w.locked) {
    const key = holdsKey(actor.uid, w.key, ctx);
    if (!key) throw new ActionError("It's locked.");
    delete w.locked;
    log(table, `${me.name} unlocked a door with the ${key}.`);
  }
  if (open) w.open = true;
  else delete w.open;
  log(table, `${me.name} ${open ? "opened" : "closed"} a door.`);
  return true;
}

/** What a player can do from where their character stands: things to use and doors to open. */
export function nearbyFor(table: TableState, uid: string): { items: MapItem[]; doors: Wall[] } {
  const me = Object.values(table.tokens).find((t) => t.ownerId === uid);
  if (!me) return { items: [], doors: [] };
  return {
    items: (table.map.items ?? []).filter((i) => i.thing && !i.hidden && canReach(i, me) && !(i.thing.done && i.thing.kind !== "lever" && i.thing.kind !== "read" && i.thing.kind !== "portal")),
    doors: (table.map.walls ?? []).filter((w) => w.door && !w.secret && besideWall(w, me)),
  };
}
