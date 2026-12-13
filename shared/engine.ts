// The game rules. Runs in the GM's browser, which hosts the live table, and in the
// createGame function (for the starting table). Every action from a player or the GM
// goes through applyAction, which checks whether that person may do it.
// Combat turns, decks, Pages and clashes live in combat.ts.
import { changeTeams, setTeam, teamByName } from "./teams.ts";
import { stashPut, stashTake } from "./stash.ts";
import { cleanPhases, enterPhase, nextPhase, phasesAfter } from "./bossPhases.ts";
import { chooseEffect, choicesAfter } from "./choices.ts";
import type { DeckEntry, Page, ResistanceSet } from "./character.ts";
import {
  activeToken,
  actingToken,
  addCombatant,
  aim,
  aimTarget,
  coverChoice,
  setCover,
  dropCombatant,
  endTurn,
  finishCombat,
  panicByOverride,
  panicRecovery,
  canRecoverFromPanic,
  canRevive,
  koRecovery,
  rest,
  pinnedBy,
  pickUpWeapon,
  rollSpeed,
  slot,
  useItem,
  sortOrder,
  storyRoll,
  contest,
  markSpeedRoll,
  speedText,
  startCombat,
  withContext,
  unlockEgo,
  afterMove,
  type EngineContext,
} from "./combat.ts";
import { ActionError, clamp, log, occupied, type Actor } from "./core.ts";
import { parseDice, rollDice } from "./dice.ts";
import { walkSteps } from "./sight.ts";
import { hazardsOnMove, setAreasOn, setZonesOn, stepCost } from "./mapZones.ts";
import { setMapLightOn, setTokenLightOn } from "./lighting.ts";
import { placeArea, removeArea } from "./areas.ts";
import { blocksMove } from "./walls.ts";
import {
  addMapItem,
  arrangeMapItem,
  createMap,
  currentMapId,
  deleteMap,
  drawFogOn,
  fogAllOn,
  addWallsOn,
  removeWallsOn,
  setWallsOn,
  setDoorOn,
  updateWallOn,
  placeToken,
  removeMapItem,
  setMapItems,
  setTokenHidden,
  switchMap,
  updateMap,
  updateMapItem,
} from "./maps.ts";
import { newId } from "./id.ts";
import { clearChat, sayInChat } from "./chat.ts";
import { damageThing, noticeRoll, playerSetDoor, revealThing, setLocked, springTraps, useThing } from "./mapThings.ts";
import { addPopup, clearPopups, closePopup, popupBuy, popupRoll, popupTakeLoot, removePopup, sendPopup } from "./popups.ts";
import { lootPopup, lootSummary } from "./loot.ts";
import { giveItem, settleTransfer } from "./transfers.ts";
import { approveCraft, combineFragments, declineCraft, dismissCraft, requestCraft, rollCraft } from "./crafting.ts";
import { answerGm, askGm, dismissQuestion } from "./questions.ts";
import { groupActions } from "./groupActions.ts";
import { payQuest } from "./quests.ts";
import { postTableRoll } from "./randomTables.ts";
import { importTableParts } from "./packageTable.ts";
import { moveScene, removeScene, saveScene, takeSnapshot, undoScene } from "./scenes.ts";
import { dropFaded, playEffect, playSound, saveSoundboard, setSoundVolume, soundControl } from "./sound.ts";
import { afterAction as encounterAfterAction, MAX_SPAWNS, placedRecord, startingEffects, type EncounterSpawn } from "./encounters.ts";
import { moveCalendar, removeClock, removeTimer, saveClock, saveTimer, setCalendar, tickClock, timerControl } from "./clocks.ts";
import { setAhn } from "./rewards.ts";
import { createMapFolder, deleteMapFolder, renameMapFolder, setMapFolder } from "./mapFolders.ts";
import { canThrow, cleanTokenItems, linkItem, moveCost } from "./ruleset.ts";
import { cleanSecrets } from "./secrets.ts";
import { cleanBehavior } from "./behavior.ts";
import { currentLook, setTokenLooks, showLook, tokenLooks, type TokenLook } from "./tokenLooks.ts";
import { TEAM_TACTICS, type Resources, type Side, type SpawnData, type TableAction, type TableState, type TeamTactics, type Token, type TokenGearInfo } from "./types.ts";

export { activeToken, canRecoverFromPanic, canRevive, ActionError, newId, type Actor, type EngineContext };
export { ammoLoaded, canAttackUnopposed, clashableDice, egoLocked, throwLanding, weaponDown, gmAsksClash, gmChoosesClash, guardDice, pinnedBy, revivable, threatDice, unopposedDice, validTargets } from "./combat.ts";
export type { Loadout, RollPurpose } from "./combat.ts";

const PLAYER_COLORS = ["#4fb3bf", "#e0b04f", "#9b7ede", "#6cc070", "#e07a9b", "#5c8fe0"];

function defaultResources(): Resources {
  // Placeholder values until rank/stat tables are filled in the rules.
  return { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
}

function makeToken(name: string, side: Side, x: number, y: number, color: string): Token {
  return { id: newId(), name, side, x, y, color, resources: defaultResources() };
}

export function newTable(): TableState {
  const enemy = makeToken("Sweeper", "enemy", 12, 4, "#d9534f");
  return {
    map: { id: newId(), name: "Training Floor", width: 16, height: 10 },
    tokens: { [enemy.id]: enemy },
    log: ["Table created."],
  };
}

/** Name, max values and combat stats for a player's token, from their character sheet. */
export interface SeatProfile {
  name: string;
  max: Pick<Resources, "maxHp" | "maxStagger" | "maxSanity" | "maxLight">;
  justice: number;
  resistances?: ResistanceSet;
  staggerResistances?: ResistanceSet;
  portrait?: string;
  /** The character's extra token looks (shared/tokenLooks.ts). */
  looks?: TokenLook[];
}

/**
 * Gives a player a token the first time they sit at the table, and keeps an existing token's
 * name and max values in step with their character. Called by the host, never by a device.
 * Returns false if nothing changed.
 */
export function seatPlayer(table: TableState, actor: Actor, profile?: SeatProfile): boolean {
  const existing = Object.values(table.tokens).find((t) => t.ownerId === actor.uid);
  const name = profile?.name.trim() || actor.displayName;
  if (!existing) {
    const n = Object.values(table.tokens).filter((t) => t.side === "player").length;
    const token = makeToken(name, "player", 2, clamp(2 + n, 0, table.map.height - 1), PLAYER_COLORS[n % PLAYER_COLORS.length]);
    token.ownerId = actor.uid;
    if (profile) {
      const m = profile.max;
      token.resources = { ...token.resources, ...m, hp: m.maxHp, stagger: m.maxStagger, light: m.maxLight };
      token.justice = profile.justice;
      if (profile.resistances) token.resistances = profile.resistances;
      if (profile.staggerResistances) token.staggerResistances = profile.staggerResistances;
      if (profile.portrait) token.portrait = profile.portrait;
      setTokenLooks(token, tokenLooks(profile.portrait, profile.looks));
    }
    table.tokens[token.id] = token;
    log(table, `${name} took a seat.`);
    return true;
  }
  if (!profile) return false;
  const r = existing.resources;
  const m = profile.max;
  const next: Resources = {
    ...r,
    ...m,
    hp: Math.min(r.hp, m.maxHp),
    stagger: Math.min(r.stagger, m.maxStagger),
    light: Math.min(r.light, m.maxLight),
    sanity: Math.min(r.sanity, m.maxSanity),
  };
  const sameRes =
    JSON.stringify([existing.resistances ?? null, existing.staggerResistances ?? null]) ===
    JSON.stringify([profile.resistances ?? null, profile.staggerResistances ?? null]);
  // The token keeps the look its player or the GM switched to, while the sheet still has it.
  const looks = tokenLooks(profile.portrait, profile.looks);
  let pictureChanged: boolean;
  if (looks) pictureChanged = setTokenLooks(existing, looks, currentLook(existing));
  else {
    pictureChanged = setTokenLooks(existing, undefined) || (existing.portrait ?? "") !== (profile.portrait ?? "");
    if (profile.portrait) existing.portrait = profile.portrait;
    else delete existing.portrait;
  }
  const changed =
    existing.name !== name ||
    existing.justice !== profile.justice ||
    !sameRes ||
    pictureChanged ||
    (Object.keys(next) as (keyof Resources)[]).some((k) => next[k] !== r[k]);
  existing.name = name;
  existing.resources = next;
  existing.justice = profile.justice;
  if (profile.resistances) existing.resistances = profile.resistances;
  else delete existing.resistances;
  if (profile.staggerResistances) existing.staggerResistances = profile.staggerResistances;
  else delete existing.staggerResistances;
  return changed;
}

/**
 * Applies one action to the table in place. Returns false if nothing changed.
 * Throws ActionError with a message for the person if they aren't allowed to do it.
 * The host passes ctx so combat can read players' decks from their character sheets.
 */
export function applyAction(table: TableState, action: TableAction, actor: Actor, ctx?: EngineContext): boolean {
  return withContext(ctx, () => {
    const before = { combat: !!table.combat, round: table.combat?.round ?? 0 };
    const changed = apply(table, action, actor, ctx);
    // "Skip their current turn" landed during that character's own Combat Actions: their turn ends now.
    const c = table.combat;
    if (c?.endNow) {
      if (c.phase === "actions" && activeToken(table)?.id === c.endNow) endTurn(table);
      else delete c.endNow;
    }
    // A placed encounter's reinforcements arrive on their round, and its reward pays when combat ends.
    const encounter = table.encounter ? encounterAfter(table, before, ctx) : false;
    // Boss phases whose condition is now met start (shared/bossPhases.ts).
    const phaseLines = changed || encounter ? phasesAfter(table) : [];
    for (const line of phaseLines) log(table, line);
    // "Let them choose" picks nobody made before the turn moved on take their fallback.
    const chose = changed || encounter ? choicesAfter(table) : false;
    return encounter || changed || phaseLines.length > 0 || chose;
  });
}

const HOST_GM: Actor = { uid: "", role: "gm", displayName: "The GM" };

/** Places one copy of an encounter's character; returns its token id (on whichever map it went to). */
function spawnCopy(table: TableState, s: EncounterSpawn, template: SpawnData, mapId: string | undefined, ctx?: EngineContext): string | undefined {
  const onTable = !mapId || mapId === currentMapId(table);
  const tokens = onTable ? table.tokens : table.maps?.[mapId]?.tokens;
  if (!tokens) return undefined;
  const had = new Set(Object.keys(tokens));
  if (s.behavior) template = { ...template, behavior: s.behavior };
  apply(table, { type: "spawnEnemy", templateId: s.templateId, template, x: s.x, y: s.y, hidden: s.hidden === true, ...(onTable ? {} : { mapId }) }, HOST_GM, ctx);
  const id = Object.keys(tokens).find((k) => !had.has(k));
  const effects = startingEffects(s.effects);
  if (id && effects.length) tokens[id].effects = effects;
  // Its encounter group's team, by name (added, fighting everyone, when the game has none by that name).
  const team = id && s.team ? teamByName(table, s.team, true, newId) : undefined;
  if (id && team) setTeam(table, tokens[id], team);
  return id;
}

function encounterAfter(table: TableState, before: { combat: boolean; round: number }, ctx?: EngineContext): boolean {
  return encounterAfterAction(table, before, {
    spawn: (s, template) => spawnCopy(table, s, template, undefined, ctx),
    payReward: (title, { pile: _p, ...reward }, text, to) =>
      sendPopup(table, { type: "sendPopup", title, text, deal: { kind: "reward", when: "now", ...reward }, ...(to?.length ? { to } : {}) }, ctx),
    payPile: (title, items, ahn, text, to) =>
      addPopup(table, lootPopup({ title, text: [text, `Spoils to share: ${lootSummary(items, ahn)}. Take what you want.`].filter(Boolean).join("\n\n"), items, ahn, ...(to?.length ? { to } : {}) }, ctx)),
    postRoll: (lines) => postTableRoll(table, { lines, by: "The GM" }, now(ctx)),
  }, ctx);
}

function apply(table: TableState, action: TableAction, actor: Actor, ctx?: EngineContext): boolean {
  if (!action || typeof action !== "object") throw new ActionError("Bad request.");
  const isGm = actor.role === "gm";
  const gmOnly = () => {
    if (!isGm) throw new ActionError("GM only.");
  };
  // Adding and removing tokens on a map the players aren't on (the GM getting it ready): run the
  // action on that map, with nothing in the shared log to give it away.
  if ((action.type === "addToken" || action.type === "spawnEnemy" || action.type === "removeToken") && action.mapId) {
    gmOnly();
    if (action.mapId !== currentMapId(table)) {
      const saved = table.maps?.[String(action.mapId)];
      if (!saved) throw new ActionError("Map not found.");
      return apply({ map: saved, tokens: saved.tokens, log: [] }, { ...action, mapId: undefined }, actor, ctx);
    }
  }
  const tokenOf = (id: unknown) => {
    const t = table.tokens[String(id)];
    if (!t) throw new ActionError("Token not found.");
    return t;
  };
  const say = (line: string) => log(table, line);
  const { width, height } = table.map;
  const combat = table.combat;
  const inCombat = () => {
    if (!combat) throw new ActionError("Combat hasn't started.");
    return combat;
  };
  /** In combat, a player's movement spends Movement Points and is blocked while an enemy's Page targets them. */
  const spendMovement = (token: Token, cost: number) => {
    const c = inCombat();
    const by = pinnedBy(table, token);
    if (by) throw new ActionError(`${token.name} is targeted by ${by.name}'s attack and can't move.`);
    if (cost > c.movementLeft) throw new ActionError(`That's ${cost} tiles; ${token.name} has ${c.movementLeft} Movement left.`);
    c.movementLeft -= cost;
  };
  /**
   * What a player's move costs in tiles. With "Walls block movement" on, it's the steps around the
   * walls and closed doors, and a move with no way through is refused; otherwise a straight line.
   */
  const walled = ctx?.wallsBlockMovement?.() === true && !!table.map.walls?.length;
  // Difficult terrain (shared/mapZones.ts) makes a move count step by step, 2 for each tile of it.
  const terrain = stepCost(table.map);
  const pathCost = (token: Token, to: { x: number; y: number }, most: number) => {
    if (!walled && !terrain) return moveCost(token, to);
    const steps = walkSteps(table.map, token, most, walled ? blocksMove : () => false, terrain).get(`${to.x},${to.y}`);
    if (steps === undefined) throw new ActionError(moveCost(token, to) > most ? `${token.name} can't get there with the Movement left.` : "A wall is in the way.");
    return steps;
  };
  /**
   * Moves a token. The GM moves anything, any time, for free. Players move their own token
   * freely outside combat; in combat only during their own Combat Actions, spending Movement.
   */
  /** A token the GM locked in place doesn't move until they unlock it. */
  const notLocked = (token: Token) => {
    if (token.locked) throw new ActionError(isGm ? `${token.name} is locked in place. Unlock it to move it.` : `The GM locked ${token.name} in place.`);
  };
  const moveToken = (token: Token, x: number, y: number) => {
    const to = { x: clamp(x, 0, width - 1), y: clamp(y, 0, height - 1) };
    if (to.x === token.x && to.y === token.y) return false;
    notLocked(token);
    if (!isGm) {
      if (token.ownerId !== actor.uid) throw new ActionError("You can't move that token.");
      if (combat) {
        if (actingToken(table, actor).id !== token.id) throw new ActionError("It isn't your turn.");
        if (occupied(table, to.x, to.y, token.id)) throw new ActionError("Someone is already there.");
        spendMovement(token, pathCost(token, to, combat.movementLeft));
      } else if (walled) pathCost(token, to, width * height);
    }
    token.x = to.x;
    token.y = to.y;
    springTraps(table, token);
    hazardsOnMove(table, token);
    if (combat) afterMove(table, token);
    return true;
  };

  switch (action.type) {
    case "move": {
      const token = tokenOf(action.tokenId);
      return moveToken(token, action.x, action.y);
    }
    case "step": {
      const token = tokenOf(action.tokenId);
      return moveToken(token, token.x + clamp(action.dx, -1, 1), token.y + clamp(action.dy, -1, 1));
    }
    case "turnMove": {
      // From the board or the active player's phone: always within Movement Points.
      const token = actingToken(table, actor);
      const to = { x: clamp(action.x, 0, width - 1), y: clamp(action.y, 0, height - 1) };
      if (moveCost(token, to) === 0) return false;
      notLocked(token);
      if (occupied(table, to.x, to.y, token.id)) throw new ActionError("Someone is already there.");
      spendMovement(token, pathCost(token, to, inCombat().movementLeft));
      token.x = to.x;
      token.y = to.y;
      springTraps(table, token);
      hazardsOnMove(table, token);
      afterMove(table, token);
      return true;
    }
    case "addToken": {
      gmOnly();
      const side: Side = action.side === "player" ? "player" : "enemy";
      const name = String(action.name ?? "").trim().slice(0, 24) || "Enemy";
      const token = makeToken(name, side, clamp(action.x, 0, width - 1), clamp(action.y, 0, height - 1), side === "enemy" ? "#d9534f" : "#4fb3bf");
      table.tokens[token.id] = token;
      if (action.hidden === true) token.hidden = true;
      else say(`GM added ${token.name}.`);
      return true;
    }
    case "removeToken": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      dropCombatant(table, token.id);
      delete table.tokens[token.id];
      say(`GM removed ${token.name}.`);
      return true;
    }
    case "setResources": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      const applied: string[] = [];
      for (const [key, value] of Object.entries(action.patch ?? {})) {
        if (key in token.resources && typeof value === "number" && Number.isFinite(value)) {
          token.resources[key as keyof Resources] = Math.round(value);
          applied.push(`${key}=${Math.round(value)}`);
        }
      }
      // Overrides can bring a character back (or knock them out).
      const r = token.resources;
      const nowStaggered = r.stagger <= 0;
      const upkeeps = nowStaggered && token.status?.staggered ? (token.status.staggerUpkeeps ?? 0) : 0;
      // An Unconscious character (a Non-Lethal Blow) sits at 1 Health: only setting their Health wakes them.
      const sleeping = !!token.status?.unconscious && !("hp" in (action.patch ?? {}));
      token.status = { ...token.status, knockedOut: r.hp <= 0 || sleeping, staggered: nowStaggered, staggerUpkeeps: upkeeps };
      // Health above 0 brings back even the Dead (Knocked Out rules); the revive count starts over.
      if (r.hp > 0 && !sleeping) {
        delete token.status.dead;
        delete token.status.unconscious;
        delete token.status.koUpkeeps;
        delete token.status.koRecoveryFails;
      }
      if (applied.length) say(`GM override: ${token.name} ${applied.join(", ")}`);
      panicByOverride(table, token);
      return applied.length > 0;
    }
    case "setNote": {
      // Notes live outside the shared table; the host stores them. This only checks permission.
      gmOnly();
      tokenOf(action.tokenId);
      return false;
    }
    case "setLook": {
      const token = tokenOf(action.tokenId);
      if (!isGm && token.ownerId !== actor.uid) throw new ActionError("You can only change your own token's look.");
      if (!token.looks?.length) throw new ActionError(`${token.name} has no other looks.`);
      const look = Number(action.look);
      if (!Number.isInteger(look) || look < 0 || look >= token.looks.length) throw new ActionError("That look isn't there anymore.");
      return showLook(token, look);
    }
    case "renameToken": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      if (token.side === "player") throw new ActionError("Players' tokens take their name from the character sheet.");
      const name = String(action.name ?? "").trim().slice(0, 24);
      if (!name || name === token.name) return false;
      token.name = name;
      return true;
    }
    case "setJustice": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      token.justice = clamp(action.justice, -20, 50);
      return true;
    }
    case "setSecret": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      if (token.side === "player") throw new ActionError("Players' characters can't have secrets.");
      const next = cleanSecrets(action.secret);
      if (JSON.stringify(next) === JSON.stringify(token.secret ?? {})) return false;
      if (Object.keys(next).length) token.secret = next;
      else delete token.secret;
      return true;
    }
    case "setBehavior": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      if (token.side === "player") throw new ActionError("Players play their own characters.");
      const next = action.behavior === null ? undefined : cleanBehavior(action.behavior);
      if (JSON.stringify(next ?? null) === JSON.stringify(token.behavior ?? null)) return false;
      if (next) token.behavior = next;
      else delete token.behavior;
      return true;
    }
    case "teams": {
      gmOnly();
      const before = JSON.stringify(table.teams ?? null);
      const err = changeTeams(table, action.op);
      if (err) throw new ActionError(err);
      return JSON.stringify(table.teams ?? null) !== before || action.op?.op === "remove";
    }
    case "setTeam": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      const before = token.team;
      const err = setTeam(table, token, String(action.team ?? ""));
      if (err) throw new ActionError(err);
      return token.team !== before;
    }
    case "setSees": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      const id = String(action.targetId).slice(0, 80);
      const list = new Set(token.sees ?? []);
      if (action.on === true) list.add(id);
      else list.delete(id);
      const next = [...list].filter((x) => table.tokens[x]).slice(0, 40);
      if (next.length) token.sees = next;
      else delete token.sees;
      return true;
    }
    case "teamTactics": {
      gmOnly();
      inCombat();
      const c = table.combat!;
      const next = TEAM_TACTICS.some((x) => x.value === action.tactics) ? (action.tactics as TeamTactics) : undefined;
      if (next === c.teamTactics) return false;
      if (next) c.teamTactics = next;
      else delete c.teamTactics;
      return true;
    }
    case "chooseEffect":
      return chooseEffect(table, String(action.choiceId ?? ""), Number(action.index), actor);
    case "bossPhase": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      if (!nextPhase(token)) throw new ActionError(`${token.name} has no phase left.`);
      for (const line of enterPhase(table, token)) say(line);
      return true;
    }
    case "bark": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      const text = String(action.text ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
      if (!text) return false;
      say(`${token.name}: "${text}"`);
      return true;
    }
    case "setResistances": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      token.resistances = cleanResistances(action.resistances);
      if (action.staggerResistances) token.staggerResistances = cleanResistances(action.staggerResistances);
      return true;
    }
    case "setEnemyDeck": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      if (token.side === "player") throw new ActionError("Players use their character's decks.");
      token.pages = (Array.isArray(action.pages) ? action.pages : []).slice(0, 60) as Page[];
      token.deck = cleanDeckEntries(action.deck);
      return true;
    }
    case "spawnEnemy": {
      gmOnly();
      const t = action.template;
      // Each copy is its own token with its own Health and so on; it shares only the starting values.
      const same = Object.values(table.tokens).filter((x) => x.templateId === action.templateId).length;
      const name = (String(t.name ?? "").trim().slice(0, 24) || "Enemy") + (same ? ` ${same + 1}` : "");
      const side: Side = t.side === "ally" || t.side === "neutral" ? t.side : "enemy";
      const token = makeToken(name, side, clamp(action.x, 0, width - 1), clamp(action.y, 0, height - 1), String(t.color || "#d9534f"));
      const n = (v: unknown, d: number) => Math.max(1, Math.round(Number(v) || d));
      const maxHp = n(t.maxHp, 30);
      const maxStagger = n(t.maxStagger, 20);
      const maxLight = n(t.maxLight, 3);
      const maxSanity = n(t.maxSanity, 15);
      token.resources = { hp: maxHp, maxHp, stagger: maxStagger, maxStagger, light: maxLight, maxLight, sanity: 0, maxSanity };
      token.justice = clamp(t.justice, -20, 50);
      if (t.rank !== undefined && Number(t.rank) >= 1 && Number(t.rank) <= 9) token.rank = Math.round(Number(t.rank));
      token.resistances = cleanResistances(t.resistances);
      token.staggerResistances = cleanResistances(t.staggerResistances);
      token.pages = (Array.isArray(t.pages) ? t.pages : []).slice(0, 60) as Page[];
      token.deck = cleanDeckEntries(t.deck);
      if (Array.isArray(t.passiveEffects) && t.passiveEffects.length) token.passiveEffects = t.passiveEffects.slice(0, 30).map((x) => String(x).slice(0, 80));
      token.templateId = String(action.templateId);
      if (typeof t.portrait === "string" && t.portrait) token.portrait = t.portrait;
      setTokenLooks(token, tokenLooks(token.portrait, t.looks));
      const secret = cleanSecrets(t.secret);
      if (Object.keys(secret).length) token.secret = secret;
      const gear = cleanGear(t.gear);
      if (gear) token.gear = gear;
      // The GM's item library has the items' current details (the host has it loaded already).
      const items = cleanTokenItems(t.items).map((i) => {
        const lib = i.templateId ? ctx?.sheets?.item(i.templateId) : undefined;
        return lib ? linkItem(i, { [i.templateId!]: lib }) : i;
      });
      if (items.length) token.items = items;
      const behavior = cleanBehavior(t.behavior);
      if (behavior) token.behavior = behavior;
      const phases = cleanPhases(t.phases);
      if (phases) token.phases = phases;
      // Find a free tile near where it was asked for.
      for (let r = 0; occupied(table, token.x, token.y, token.id) && r < Math.max(width, height); r++) {
        const spot = reachableTiles(table, token, r + 1).values().next().value;
        if (spot) [token.x, token.y] = spot.split(",").map(Number);
      }
      table.tokens[token.id] = token;
      if (action.hidden === true) token.hidden = true;
      else say(`GM placed ${token.name}.`);
      return true;
    }
    case "startCombat": {
      gmOnly();
      if (combat) throw new ActionError("Combat is already running.");
      const ids = [...new Set((action.tokenIds ?? []).map(String))].filter((id) => table.tokens[id]);
      if (!ids.length) throw new ActionError("Pick at least one character for the turn order.");
      for (const id of ids) reveal(table.tokens[id]);
      startCombat(table, ids, ctx);
      return true;
    }
    case "createMap":
      gmOnly();
      createMap(table, action);
      return true;
    case "updateMap":
      gmOnly();
      updateMap(table, action);
      return true;
    case "switchMap":
      gmOnly();
      return switchMap(table, action.mapId);
    case "deleteMap":
      gmOnly();
      deleteMap(table, action.mapId);
      return true;
    case "createMapFolder":
      gmOnly();
      createMapFolder(table, action);
      return true;
    case "renameMapFolder":
      gmOnly();
      renameMapFolder(table, action);
      return true;
    case "deleteMapFolder":
      gmOnly();
      deleteMapFolder(table, action.folderId);
      return true;
    case "setMapFolder":
      gmOnly();
      return setMapFolder(table, action);
    case "addMapItem":
      gmOnly();
      addMapItem(table, action);
      return true;
    case "updateMapItem":
      gmOnly();
      return updateMapItem(table, action);
    case "removeMapItem":
      gmOnly();
      removeMapItem(table, action);
      return true;
    case "arrangeMapItem":
      gmOnly();
      return arrangeMapItem(table, action);
    case "setMapItems":
      gmOnly();
      setMapItems(table, action);
      return true;
    case "placeToken":
      gmOnly();
      return placeToken(table, action);
    case "setTokenHidden":
      gmOnly();
      return setTokenHidden(table, action);
    case "lockToken": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      const locked = action.locked === true;
      if (!!token.locked === locked) return false;
      if (locked) token.locked = true;
      else delete token.locked;
      return true;
    }
    case "chat":
      return sayInChat(table, actor, action.text, now(ctx), newId());
    case "clearChat":
      gmOnly();
      return clearChat(table);
    case "drawFog":
      gmOnly();
      return drawFogOn(table, action);
    case "fogAll":
      gmOnly();
      return fogAllOn(table, action);
    case "setAreas":
      gmOnly();
      return setAreasOn(table, action);
    case "setZones":
      gmOnly();
      return setZonesOn(table, action);
    case "setMapLight":
      gmOnly();
      return setMapLightOn(table, action);
    case "setTokenLight":
      gmOnly();
      return setTokenLightOn(table, action);
    case "addWalls":
      gmOnly();
      return addWallsOn(table, action);
    case "removeWalls":
      gmOnly();
      return removeWallsOn(table, action);
    case "setWalls":
      gmOnly();
      return setWallsOn(table, action);
    case "setDoor":
      // Players open doors beside them with "Players use things on the map" on.
      if (!isGm) return playerSetDoor(table, actor, action, ctx);
      return setDoorOn(table, action);
    case "updateWall":
      gmOnly();
      return updateWallOn(table, action);
    case "useThing":
      return useThing(table, actor, action, ctx);
    case "revealThing":
      gmOnly();
      return revealThing(table, action);
    case "setLocked":
      gmOnly();
      return setLocked(table, action);
    case "damageThing":
      gmOnly();
      return damageThing(table, action, ctx);
    case "noticeRoll":
      gmOnly();
      noticeRoll(table, actor, action, ctx);
      return true;
    case "placeArea":
      gmOnly();
      placeArea(table, action.area);
      return true;
    case "removeArea":
      gmOnly();
      return removeArea(table, action.areaId);
    case "endCombat": {
      gmOnly();
      if (!combat) return false;
      finishCombat(table, ctx);
      say("Combat ended.");
      return true;
    }
    case "addCombatant": {
      gmOnly();
      const c = inCombat();
      const token = tokenOf(action.tokenId);
      if (c.order.some((x) => x.tokenId === token.id)) throw new ActionError(`${token.name} is already in the turn order.`);
      if (c.joining?.includes(token.id)) throw new ActionError(`${token.name} already joins when the round ends.`);
      reveal(token);
      addCombatant(table, token, ctx);
      return true;
    }
    case "removeCombatant": {
      gmOnly();
      inCombat();
      const token = tokenOf(action.tokenId);
      dropCombatant(table, token.id);
      if (table.combat) say(`${token.name} left the turn order.`);
      return true;
    }
    case "reorderCombatant": {
      gmOnly();
      const c = inCombat();
      const i = c.order.findIndex((x) => x.tokenId === action.tokenId);
      const j = typeof action.to === "number" && Number.isFinite(action.to) ? Math.round(action.to) : i + (action.dir === -1 ? -1 : 1);
      if (i < 0 || j < 0 || j >= c.order.length || j === i) return false;
      const activeId = c.order[c.turn].tokenId;
      const [moved] = c.order.splice(i, 1);
      c.order.splice(j, 0, moved);
      c.turn = c.order.findIndex((x) => x.tokenId === activeId);
      return true;
    }
    case "rerollSpeed": {
      gmOnly();
      const c = inCombat();
      const activeId = c.order[c.turn].tokenId;
      c.order = sortOrder(
        table,
        c.order
          .filter((x) => table.tokens[x.tokenId])
          .map((x) => rollSpeed(table, table.tokens[x.tokenId], x.baseDice ?? x.dice)),
      );
      c.turn = Math.max(0, c.order.findIndex((x) => x.tokenId === activeId));
      markSpeedRoll(c, c.order.map((x) => x.tokenId));
      say(`Speed re-rolled: ${c.order.map((x) => speedText(table.tokens[x.tokenId], x)).join(", ")}.`);
      return true;
    }
    case "endTurn": {
      inCombat();
      const active = activeToken(table)!;
      // The GM can end any turn (e.g. to skip someone); a player ends their own during Combat Actions.
      if (!isGm) actingToken(table, actor);
      say(`${active.name} ended their turn.`);
      endTurn(table);
      return true;
    }
    case "aim":
      aim(table, actor, action.source, action.cardId, action.die === undefined ? undefined : clamp(action.die, 0, 20));
      return true;
    case "panicRecovery":
      panicRecovery(table, actor, String(action.tokenId), ctx);
      return true;
    case "koRecovery":
      koRecovery(table, actor, String(action.tokenId), ctx);
      return true;
    case "rest":
      gmOnly();
      rest(table, action.hours, Array.isArray(action.tokenIds) ? action.tokenIds.map(String) : undefined, ctx);
      return true;
    case "storyRoll":
      // A popup's roll (popupRoll) is the GM asking, so it works either way.
      if (actor.role !== "gm" && ctx?.playersStoryRoll?.() === false) throw new ActionError("Your GM has turned off Story Rolls from players.");
      storyRoll(table, actor, tokenOf(action.tokenId), action.stat, ctx);
      return true;
    case "contest":
      gmOnly();
      contest(table, actor, tokenOf(action.tokenId), action.stat, tokenOf(action.targetId), action.targetStat, ctx, [action.rank, action.targetRank]);
      return true;
    // Nothing in the log: the log is shared, and a popup may be meant for some players only.
    case "sendPopup":
      gmOnly();
      sendPopup(table, action, ctx);
      return true;
    case "payQuest":
      gmOnly();
      payQuest(table, action, ctx);
      return true;
    case "removePopup":
      gmOnly();
      return removePopup(table, action.popupId);
    case "clearPopups":
      gmOnly();
      return clearPopups(table, action.popupId);
    case "closePopup":
      if (isGm) throw new ActionError("Take a popup down instead.");
      return closePopup(table, actor, action.popupId, ctx);
    case "popupRoll":
      if (isGm) throw new ActionError("Players roll for their own popups.");
      popupRoll(table, actor, action.popupId, action.stat, ctx);
      return true;
    case "popupBuy":
      if (isGm) throw new ActionError("Players buy from their own popups.");
      popupBuy(table, actor, action.popupId, ctx);
      return true;
    case "giveItem":
      if (isGm) throw new ActionError("Change players' inventories on their sheets instead.");
      giveItem(table, actor, action, ctx);
      return true;
    case "settleTransfer":
      gmOnly();
      settleTransfer(table, action.transferId, action.approve === true, ctx);
      return true;
    case "requestCraft":
      if (isGm) throw new ActionError("Players ask to craft from their own Schematics.");
      requestCraft(table, actor, action, ctx);
      return true;
    case "approveCraft":
      gmOnly();
      approveCraft(table, action);
      return true;
    case "declineCraft":
      gmOnly();
      declineCraft(table, action);
      return true;
    case "rollCraft":
      if (isGm) throw new ActionError("Players roll for their own crafting.");
      rollCraft(table, actor, action, ctx);
      return true;
    case "dismissCraft":
      return dismissCraft(table, actor, action.craftId);
    case "combineFragments":
      if (isGm) throw new ActionError("Players combine their own fragments.");
      combineFragments(table, actor, action, ctx);
      return true;
    case "askItem": {
      // "What am I missing": a player asks a party member for a material, in the log for everyone.
      if (isGm) throw new ActionError("Players ask each other for items.");
      const who = (uid: string, fallback: string) => Object.values(table.tokens).find((t) => t.ownerId === uid && t.side === "player")?.name || fallback;
      const name = String(action.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      if (!name || !action.to || action.to === actor.uid) return false;
      say(`${who(actor.uid, actor.displayName)} asks ${who(String(action.to), "a party member")} for ${name}.`);
      return true;
    }
    case "stashPut":
    case "stashTake":
      if (isGm) throw new ActionError("Players put items in the stash and take them out.");
      if (ctx?.partyStash?.() !== true) throw new ActionError("Your GM hasn't turned on the party stash.");
      if (action.type === "stashPut") stashPut(table, actor, action, ctx);
      else stashTake(table, actor, action, ctx);
      return true;
    case "askGm":
      askGm(table, actor, action, now(ctx));
      return true;
    case "answerGm":
      gmOnly();
      answerGm(table, action, now(ctx));
      return true;
    case "dismissQuestion":
      return dismissQuestion(table, actor, action.questionId);
    case "groupAct": {
      gmOnly();
      let changed = false;
      for (const a of groupActions(table, action.tokenIds, action.op, newId)) changed = apply(table, a, actor, ctx) || changed;
      return changed;
    }
    case "takeLoot":
      if (isGm) throw new ActionError("Players take from the loot themselves.");
      popupTakeLoot(table, actor, action.popupId, action.itemId, ctx);
      return true;
    // Ahn lives on the character sheet, not the table: nothing here changes.
    case "setAhn":
      gmOnly();
      setAhn(action.uid, action.ahn, ctx);
      return false;
    case "setEffects": {
      gmOnly();
      const token = tokenOf(action.tokenId);
      token.effects = (Array.isArray(action.effects) ? action.effects : []).slice(0, 50).map((e) => ({
        id: String(e?.id || newId()),
        name: String(e?.name ?? "").slice(0, 60),
        count: Math.max(0, Math.min(999, Math.round(Number(e?.count) || 0))),
        description: String(e?.description ?? "").slice(0, 1000),
        ...(e?.duration ? { duration: String(e.duration).slice(0, 80) } : {}),
        ...(!e?.defId && Number(e?.roundsLeft) > 0 ? { roundsLeft: Math.min(99, Math.round(Number(e.roundsLeft))) } : {}),
        ...(e?.defId ? { defId: String(e.defId).slice(0, 80) } : {}),
        ...(e?.defId && Number(e.pending) > 0 ? { pending: Math.min(999, Math.round(Number(e.pending))) } : {}),
        ...(e?.defId && e.sourceId ? { sourceId: String(e.sourceId).slice(0, 80) } : {}),
      }));
      return true;
    }
    case "aimTarget":
      aimTarget(table, actor, String(action.tokenId));
      return true;
    case "clearAim": {
      const c = inCombat();
      if (!c.aim) return false;
      actingToken(table, actor);
      delete c.aim;
      return true;
    }
    case "unlockEgo": {
      gmOnly();
      inCombat();
      return unlockEgo(table, String(action.tokenId).slice(0, 80), action.on === true);
    }
    case "aimNonLethal": {
      const c = inCombat();
      const token = actingToken(table, actor);
      if (!c.aim || c.aim.tokenId !== token.id) throw new ActionError("Pick a Page first.");
      if (!c.nonLethalBlows) throw new ActionError("Non-Lethal Blows are off in this game.");
      if (action.on === true) c.aim.nonLethal = true;
      else delete c.aim.nonLethal;
      return true;
    }
    case "aimThrow": {
      const c = inCombat();
      const token = actingToken(table, actor);
      if (!c.aim || c.aim.tokenId !== token.id) throw new ActionError("Pick a Page first.");
      const page = c.pages[c.aim.pageId];
      if (action.on === true) {
        if (!canThrow(page)) throw new ActionError(`${page?.name ?? "That Page"} can't be thrown: only a Weapon's Melee and Ranged Pages can.`);
        c.aim.thrown = true;
        // Targets picked for the Page as it was may be out of the throw's reach.
        c.aim.targets = [];
      } else delete c.aim.thrown;
      return true;
    }
    case "pickUpWeapon":
      inCombat();
      pickUpWeapon(table, actor, String(action.weaponId).slice(0, 80));
      return true;
    case "slot":
      slot(table, actor, action.targets?.map(String), ctx, {
        targetDie: action.targetDie === undefined ? undefined : clamp(Math.round(Number(action.targetDie) || 0), 0, 20),
        unopposed: !!action.unopposed,
        ...(action.ammo ? { ammo: String(action.ammo).slice(0, 80) } : {}),
        resolveNow: action.resolveNow === true,
        nonLethal: action.nonLethal === true,
        thrown: action.thrown === true,
      });
      return true;
    case "useItem":
      useItem(table, actor, String(action.itemId).slice(0, 80), ctx, action.tokenId === undefined ? undefined : String(action.tokenId));
      return true;
    case "setCover":
      inCombat();
      return setCover(table, actor, String(action.slotId), action.cover === "partial" || action.cover === "full" ? action.cover : null);
    case "coverChoice":
      inCombat();
      coverChoice(table, actor, String(action.slotId), action.fire === true);
      return true;
    // Clocks and calendar (shared/clocks.ts). Hidden ones never reach players, so nothing about them
    // goes in the shared log here; a shown clock filling up logs itself.
    case "saveClock":
      gmOnly();
      saveClock(table, action.clock && typeof action.clock === "object" ? action.clock : {});
      return true;
    case "tickClock":
      gmOnly();
      return tickClock(table, String(action.clockId), action.by);
    case "removeClock":
      gmOnly();
      return removeClock(table, String(action.clockId));
    case "saveTimer":
      gmOnly();
      saveTimer(table, action.timer && typeof action.timer === "object" ? action.timer : {}, now(ctx));
      return true;
    case "timerControl":
      gmOnly();
      return timerControl(table, String(action.timerId), action.op, now(ctx), action.ms);
    case "removeTimer":
      gmOnly();
      return removeTimer(table, String(action.timerId));
    case "setCalendar":
      gmOnly();
      return setCalendar(table, action.calendar && typeof action.calendar === "object" ? action.calendar : {});
    case "advanceCalendar":
      gmOnly();
      return moveCalendar(table, action.minutes);
    // Random tables (shared/randomTables.ts). The GM's tab rolls and sends the lines; a player's roll
    // is made by the host (src/net/host.ts), which reads the table and posts it the same way.
    case "tableRoll":
      gmOnly();
      postTableRoll(table, { lines: action.lines, by: ctx?.rollBy ?? "The GM", uid: ctx?.rollBy ? ctx.rollUid : undefined }, now(ctx));
      return true;
    case "gmRoll": {
      gmOnly();
      const terms = parseDice(action.expr);
      if (!terms) throw new ActionError("Roll something like 2d6+1 or d20.");
      const r = rollDice(terms);
      const what = String(action.label ?? "").trim().slice(0, 60);
      log(table, `The GM rolls ${what ? `${what}, ` : ""}${r.text}.`);
      return true;
    }
    case "rollTable":
      throw new ActionError("Your GM's screen rolls for you: try again.");
    case "placeEncounter": {
      gmOnly();
      const mapId = action.mapId && table.maps?.[action.mapId] ? action.mapId : currentMapId(table);
      const onTable = mapId === currentMapId(table);
      if (action.startCombat && !onTable) throw new ActionError("Switch to the encounter's map to start combat there.");
      if (action.startCombat && combat) throw new ActionError("Combat is already running.");
      const templates = action.templates && typeof action.templates === "object" ? action.templates : {};
      const spawns = (Array.isArray(action.spawns) ? action.spawns : []).filter((x) => templates[x?.templateId]).slice(0, MAX_SPAWNS);
      if (!spawns.length) throw new ActionError("The encounter has no characters to place.");
      const placed: string[] = [];
      const waiting: EncounterSpawn[] = [];
      for (const x of spawns) {
        const round = Math.round(Number(x.round) || 0);
        const spawn: EncounterSpawn = { templateId: String(x.templateId), x: clamp(x.x, 0, 999), y: clamp(x.y, 0, 999), ...(x.hidden ? { hidden: true } : {}), ...(x.effects ? { effects: x.effects } : {}) };
        const behavior = cleanBehavior(x.behavior);
        if (behavior) spawn.behavior = behavior;
        if (typeof x.team === "string" && x.team.trim()) spawn.team = x.team.trim().slice(0, 40);
        // Reinforcements wait (unless combat is already past their round).
        if (round >= 2 && !(combat && combat.round >= round)) waiting.push({ ...spawn, round });
        else {
          const id = spawnCopy(table, spawn, templates[spawn.templateId], mapId, ctx);
          if (id) placed.push(id);
        }
      }
      table.encounter = placedRecord({ encounterId: action.encounterId, name: action.name, mapId, waiting, templates, reward: action.reward, rewardTables: action.rewardTables, difficulty: action.difficulty, rewardTo: action.rewardTo }, now(ctx));
      if (combat) {
        table.encounter.fought = true;
        if (onTable)
          for (const id of placed) {
            reveal(table.tokens[id]);
            addCombatant(table, table.tokens[id], ctx);
          }
      }
      if (action.startCombat) {
        const party = Object.values(table.tokens).filter((t) => t.side === "player" && !t.hidden).map((t) => t.id);
        const ids = [...party, ...placed];
        for (const id of ids) reveal(table.tokens[id]);
        startCombat(table, ids, ctx);
        table.encounter.fought = true;
      }
      return true;
    }
    case "playSound":
      gmOnly();
      playSound(table, action, now(ctx));
      return true;
    case "soundControl":
      gmOnly();
      dropFaded(table, now(ctx));
      return soundControl(table, action, now(ctx));
    case "soundVolume":
      gmOnly();
      return setSoundVolume(table, action.layer, action.volume);
    case "soundEffect":
      gmOnly();
      dropFaded(table, now(ctx));
      playEffect(table, action.track, now(ctx));
      return true;
    case "saveSoundboard":
      gmOnly();
      saveSoundboard(table, action);
      return true;
    case "importTableParts":
      gmOnly();
      return importTableParts(table, action.parts, action.from);
    case "saveScene":
      gmOnly();
      saveScene(table, action.scene);
      return true;
    case "removeScene":
      gmOnly();
      return removeScene(table, action.sceneId);
    case "moveScene":
      gmOnly();
      return moveScene(table, action.sceneId, action.to);
    case "playScene": {
      gmOnly();
      const scene = table.scenes?.find((x) => x.id === action.sceneId);
      if (!scene) throw new ActionError("Scene not found.");
      takeSnapshot(table, scene.id);
      const warnings: string[] = [];
      const t = now(ctx);
      /** Runs one part; a part that can't happen is skipped with the reason. */
      const part = (what: string, run: () => unknown) => {
        try {
          run();
        } catch (err) {
          warnings.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      if (scene.mapId && scene.mapId !== currentMapId(table)) {
        if (!table.maps?.[scene.mapId]) warnings.push("Map: it was deleted, so the map stays as it is.");
        else part("Map", () => switchMap(table, scene.mapId));
      }
      if (scene.fog) part("Fog", () => fogAllOn(table, { hidden: scene.fog === "cover" }));
      for (const layer of ["music", "ambience"] as const) {
        const id = scene[layer];
        if (!id) {
          if (scene.silence && table.sound?.[layer]) soundControl(table, { layer, op: "fade" }, t);
          continue;
        }
        const p = table.sound?.playlists?.find((x) => x.id === id);
        if (!p || !p.tracks.length) warnings.push(`${layer === "music" ? "Music" : "Ambience"}: its playlist is gone or empty.`);
        else if (table.sound?.[layer]?.playlistId !== p.id || table.sound?.[layer]?.fadeFrom !== undefined)
          part(layer === "music" ? "Music" : "Ambience", () => playSound(table, { layer, tracks: p.tracks, loop: p.loop, shuffle: p.shuffle, playlistId: p.id, name: p.name }, t));
      }
      if (scene.clocks?.length) {
        let missing = 0;
        for (const id of scene.clocks) {
          const c = table.clocks?.find((x) => x.id === id);
          if (c) c.shown = true;
          else missing++;
        }
        if (missing) warnings.push(`Clocks: ${missing} ${missing === 1 ? "was" : "were"} deleted.`);
      }
      if (scene.entryId) {
        if (!action.popup) warnings.push("Popup: its library entry was deleted.");
        else part("Popup", () => sendPopup(table, { type: "sendPopup", title: action.popup!.title, text: action.popup!.text, ...(action.popup!.image ? { image: action.popup!.image } : {}) }, ctx));
      }
      if (scene.encounterId) {
        if (!action.encounter) warnings.push("Encounter: it was deleted.");
        else
          part("Encounter", () =>
            apply(table, { ...action.encounter!, type: "placeEncounter", startCombat: scene.startCombat === true && !table.combat }, actor, ctx),
          );
      }
      table.sceneAt = scene.id;
      table.sceneLast = { sceneId: scene.id, name: scene.name, at: t, canUndo: true, ...(warnings.length ? { warnings } : {}) };
      return true;
    }
    case "undoScene": {
      gmOnly();
      const name = undoScene(table);
      say(`GM undid the scene ${name}.`);
      return true;
    }
    case "clearEncounter":
      gmOnly();
      if (!table.encounter) return false;
      delete table.encounter;
      return true;
    default:
      throw new ActionError("Unknown action.");
  }
}

/** The host's clock (tests pass their own through the context). */
function now(ctx?: EngineContext): number {
  return ctx?.now?.() ?? Date.now();
}

/** Joining combat shows a hidden token to everyone. */
function reveal(token: Token | undefined) {
  if (token?.hidden) delete token.hidden;
}

function cleanResistances(r: Partial<ResistanceSet> | undefined): ResistanceSet {
  const num = (v: unknown) => Math.max(0, Math.min(10, Number(v ?? 1)));
  return { slash: num(r?.slash), pierce: num(r?.pierce), blunt: num(r?.blunt) };
}

/** The gear names a placed GM character brings along (for players, when the GM shows them). */
function cleanGear(raw: unknown): TokenGearInfo | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const g = raw as Partial<TokenGearInfo>;
  const name = (v: unknown) => String(v ?? "").slice(0, 120);
  const out: TokenGearInfo = {
    weapons: (Array.isArray(g.weapons) ? g.weapons : []).slice(0, 10).map((w) => ({ id: name(w?.id), name: name(w?.name), hands: w?.hands === 2 ? 2 : 1 })),
  };
  if (g.armor && typeof g.armor === "object") out.armor = { name: name(g.armor.name) };
  if (g.augment && typeof g.augment === "object") {
    const passives = Array.isArray(g.augment.passives) ? g.augment.passives : [];
    out.augment = { name: name(g.augment.name), passives: passives.slice(0, 30).map(name) };
  }
  return out;
}

function cleanDeckEntries(deck: unknown): DeckEntry[] {
  return (Array.isArray(deck) ? deck : [])
    .map((e) => ({ pageId: String(e?.pageId ?? ""), copies: Math.max(0, Math.min(99, Math.round(Number(e?.copies) || 0))) }))
    .filter((e) => e.pageId && e.copies > 0);
}

/** Free tiles the token can reach with the given Movement Points, as "x,y". */
export function reachableTiles(table: TableState, token: Token, movement: number, opts: { walls?: boolean } = {}): Set<string> {
  const out = new Set<string>();
  const terrain = stepCost(table.map);
  const walled = !!opts.walls && !!table.map.walls?.length;
  if (walled || terrain) {
    // With "Walls block movement" on: the steps around walls and closed doors; difficult terrain costs 2 a tile.
    for (const [key, steps] of walkSteps(table.map, token, movement, walled ? blocksMove : () => false, terrain)) {
      const [x, y] = key.split(",").map(Number);
      if (steps > 0 && !occupied(table, x, y, token.id)) out.add(key);
    }
    return out;
  }
  const { width, height } = table.map;
  for (let y = Math.max(0, token.y - movement); y <= Math.min(height - 1, token.y + movement); y++) {
    for (let x = Math.max(0, token.x - movement); x <= Math.min(width - 1, token.x + movement); x++) {
      const cost = moveCost(token, { x, y });
      if (cost > 0 && cost <= movement && !occupied(table, x, y, token.id)) out.add(`${x},${y}`);
    }
  }
  return out;
}
