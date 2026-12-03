/** Small helpers behind the usability fixes (design/usability-audit.md). */

/**
 * An error message as players should see it: without the status code or Firebase code some
 * errors carry ("No game with that invite code. [404]", "... (functions/not-found)").
 */
export function cleanErrorMessage(message: string): string {
  const clean = message
    .replace(/\s*\[\d{3}\]\s*$/, "")
    .replace(/\s*\((?:functions|auth|firestore|storage)\/[a-z-]+\)\.?\s*$/, "")
    .replace(/^Firebase:\s*/, "")
    .trim();
  return clean || "Something went wrong.";
}

/** What a board or phone says to someone who isn't in the game; they get an invite code box with it. */
export const NOT_MEMBER = "You're not in this game.";

/** One portrait in the phone's turn-order row. */
export interface TurnChip {
  tokenId: string;
  name: string;
  current: boolean;
  mine: boolean;
  /** Turns from now: 0 is the current turn, 1 is next. */
  inTurns: number;
}

/**
 * The turn order for the phone, starting with whoever's turn it is and wrapping round, so players
 * see who's next without the board. Tokens no longer on the table, or hidden from players, are skipped.
 */
export function phoneTurnOrder(
  combat: { order: { tokenId: string }[]; turn: number } | undefined,
  tokens: Record<string, { name: string }>,
  meId: string | undefined,
): TurnChip[] {
  if (!combat || !combat.order.length) return [];
  const n = combat.order.length;
  const start = Math.min(Math.max(combat.turn, 0), n - 1);
  const chips: TurnChip[] = [];
  for (let k = 0; k < n; k++) {
    const entry = combat.order[(start + k) % n];
    const t = tokens[entry.tokenId];
    if (!t) continue;
    chips.push({ tokenId: entry.tokenId, name: t.name, current: k === 0, mine: entry.tokenId === meId, inTurns: k });
  }
  return chips;
}

/** The table log for a phone: newest first, at most `max` lines, with indented detail lines kept as details. */
export function phoneLog(log: string[] | undefined, max = 60): { text: string; detail: boolean }[] {
  return (log ?? [])
    .slice(-max)
    .reverse()
    .map((line) => ({ text: line.trim(), detail: line.startsWith(" ") }))
    .filter((l) => l.text);
}

/** A step on the GM's "Get your first session ready" card (usability 6A). */
export interface SetupStep {
  key: SetupKey;
  label: string;
  hint: string;
  done: boolean;
}
export type SetupKey = "invite" | "characters" | "map" | "enemies" | "session" | "run";

/**
 * The first-session steps and which are done. Steps the game itself shows (players, their
 * characters, a planned session) tick themselves; the others tick once the GM has opened them,
 * which this device remembers (`visited`), so the card never costs a database read.
 */
export function setupSteps(game: { players: number; withCharacters: number; sessionPlanned: boolean }, visited: SetupKey[]): SetupStep[] {
  const seen = (k: SetupKey) => visited.includes(k);
  return [
    { key: "invite", label: "Invite your players", hint: "Send them the invite link. It walks them through making an account.", done: game.players > 0 },
    {
      key: "characters",
      label: "Players make their characters",
      hint: "Each player opens Create my character on this page.",
      done: game.players > 0 && game.withCharacters >= game.players,
    },
    { key: "map", label: "Build a map", hint: "Background, tokens, pins and notes, in the Map editor.", done: seen("map") },
    { key: "enemies", label: "Make some enemies", hint: "In the Character editor, then place them from the GM screen's Characters menu.", done: seen("enemies") },
    { key: "session", label: "Plan the first session", hint: "Pick a time, or a few for players to choose from.", done: game.sessionPlanned || seen("session") },
    { key: "run", label: "Run the game, and open the board on the big screen", hint: "Keep the GM screen open during play: it hosts the table.", done: seen("run") },
  ];
}

/**
 * GM actions undo can't take back cleanly, because they also change things outside the table
 * (character sheets, players' popups, quest payouts) or bring in outside data.
 */
const NOT_UNDOABLE = new Set(["gmRoll", "payQuest", "rest", "sendPopup", "clearPopups", "removePopup", "closePopup", "popupBuy", "popupRoll", "takeLoot", "giveItem", "settleTransfer", "setAhn", "importTableParts", "aim", "aimTarget", "clearAim"]);

export function undoable(type: string): boolean {
  return !NOT_UNDOABLE.has(type);
}

const UNDO_LABELS: Record<string, string> = {
  move: "move",
  turnMove: "move",
  setResources: "resource change",
  setEffects: "effect change",
  removeToken: "removed token",
  spawnEnemy: "placed character",
  placeToken: "placed token",
  addToken: "added token",
  renameToken: "rename",
  endTurn: "End turn",
  step: "combat step",
  startCombat: "Start combat",
  endCombat: "End combat",
  addCombatant: "added combatant",
  removeCombatant: "removed combatant",
  reorderCombatant: "turn order change",
  slot: "slotted Page",
  drawFog: "fog",
  fogAll: "fog",
  switchMap: "map switch",
  setTokenHidden: "show or hide",
  setNote: "note",
  storyRoll: "Story Roll",
  placeEncounter: "placed encounter",
  updateMapItem: "map change",
  removeMapItem: "map change",
  addMapItem: "map change",
  setResistances: "Resistance change",
  setSecret: "shown to players",
  tickClock: "clock",
  saveClock: "clock",
  removeClock: "removed clock",
};

/** What Undo says it will take back, e.g. "Undo move". */
export function undoLabel(type: string): string {
  return UNDO_LABELS[type] ?? "last change";
}

/** The GM's last few table states, newest last, held in the hosting tab's memory only. */
export class UndoStack<T> {
  private items: { label: string; state: T }[] = [];
  private max: number;
  constructor(max = 10) {
    this.max = max;
  }
  push(label: string, state: T) {
    this.items.push({ label, state });
    if (this.items.length > this.max) this.items.shift();
  }
  pop(): { label: string; state: T } | undefined {
    return this.items.pop();
  }
  clear() {
    this.items = [];
  }
  /** The label of what Undo would take back now, if anything. */
  get next(): string | undefined {
    return this.items[this.items.length - 1]?.label;
  }
  get size() {
    return this.items.length;
  }
}

/**
 * The game's owner and roles after the owner hands it to a player or co-GM: null if `toUid` isn't
 * someone else in the game. The old owner stays in the game as a player; co-GMs stay GMs.
 */
export function handedOver(
  game: { gmId: string; members: Record<string, { displayName: string; role: "gm" | "player" }> },
  toUid: string,
): { gmId: string; members: Record<string, { displayName: string; role: "gm" | "player" }> } | null {
  const to = game.members[toUid];
  if (!to || toUid === game.gmId) return null;
  const members = Object.fromEntries(
    Object.entries(game.members).map(([uid, m]) => [uid, { ...m, role: uid === toUid ? ("gm" as const) : uid === game.gmId ? ("player" as const) : m.role }]),
  );
  return { gmId: toUid, members };
}

/** The front page's games, without the ones this person hid (usability 8B). */
export function visibleGames<T extends { id: string }>(games: T[], hidden: string[] | undefined): { shown: T[]; hidden: T[] } {
  const set = new Set(hidden ?? []);
  return { shown: games.filter((g) => !set.has(g.id)), hidden: games.filter((g) => set.has(g.id)) };
}

/** Hiding or showing a game again; keeps at most 200 ids, newest kept. */
export function toggleHidden(hidden: string[] | undefined, gameId: string, hide: boolean): string[] {
  const rest = (hidden ?? []).filter((id) => id !== gameId);
  return (hide ? [...rest, gameId] : rest).slice(-200);
}
