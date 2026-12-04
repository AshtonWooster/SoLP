// Combat replay: with the Game setting "Combat replay" on, the GM's screen keeps every Clash and
// One-Sided Attack of a combat in memory, and when combat ends it saves them once, as one document
// (games/{id}/replays/last), replacing the one before. The board can then play the last combat back
// as a highlight reel. Nothing is saved while the setting is off, and nothing during combat.
//
// The replay is made the way players' tables are: only what players could see at the end (no hidden
// tokens, nothing under the fog or out of sight, no secret Health or Stagger), so playing it back on a
// shared screen gives nothing away.
import type { ClashFx, CombatState, MapInfo, TableState, Token } from "./types.ts";

/** Most resolutions one replay keeps: the last ones of the combat. */
export const MAX_REPLAY_CLASHES = 80;

/** One resolution, with where everyone in it stood when it played. */
export interface ReplayClash {
  fx: ClashFx;
  at: Record<string, { x: number; y: number }>;
}

/** The saved replay of the last combat. */
export interface CombatReplay {
  endedAt: number;
  /** Rounds the combat lasted. */
  rounds: number;
  map: Pick<MapInfo, "name" | "width" | "height" | "background" | "hideGrid" | "walls" | "fog">;
  tokens: Record<string, Pick<Token, "id" | "name" | "side" | "color" | "portrait" | "x" | "y" | "resources">>;
  clashes: ReplayClash[];
}

/** What the host keeps while a combat runs. */
export class ReplayRecorder {
  private clashes: ReplayClash[] = [];
  private round = 0;

  /** A resolution just played on `table`. */
  record(table: TableState, fx: ClashFx) {
    const ids = [fx.a, fx.b, ...(fx.targets ?? [])];
    const at = Object.fromEntries(ids.flatMap((id) => (table.tokens[id] ? [[id, { x: table.tokens[id].x, y: table.tokens[id].y }]] : [])));
    this.clashes.push({ fx: structuredClone(fx), at });
    if (this.clashes.length > MAX_REPLAY_CLASHES) this.clashes.shift();
    this.round = table.combat?.round ?? this.round;
  }

  get size() {
    return this.clashes.length;
  }

  clear() {
    this.clashes = [];
    this.round = 0;
  }

  /**
   * The replay to save, made through `forPlayers` (the host's players' view of a table), or undefined
   * when nothing players could see happened.
   */
  build(table: TableState, forPlayers: (t: TableState) => TableState, now = Date.now()): CombatReplay | undefined {
    if (!this.clashes.length) return undefined;
    const fighters = [...new Set(this.clashes.flatMap((c) => [c.fx.a, c.fx.b, ...(c.fx.targets ?? [])]))].filter((id) => table.tokens[id]);
    // A combat state just for the players' view to filter and conceal, as it does the live one.
    const combat: CombatState = {
      round: this.round,
      order: fighters.map((tokenId) => ({ tokenId, roll: 0, bonus: 0, speed: 0, dice: 1 })),
      turn: 0,
      phase: "resolve",
      movementLeft: 0,
      pages: {},
      decks: {},
      slots: [],
      counters: {},
      fx: this.clashes.map((c, i) => ({ ...c.fx, id: i + 1 })),
      fxSeq: this.clashes.length,
    };
    const seen = forPlayers({ ...table, combat });
    const fx = seen.combat?.fx ?? [];
    if (!fx.length) return undefined;
    const tokens = Object.fromEntries(
      Object.values(seen.tokens)
        .filter((t) => fighters.includes(t.id))
        .map((t) => [t.id, { id: t.id, name: t.name, side: t.side, color: t.color, x: t.x, y: t.y, resources: t.resources, ...(t.portrait ? { portrait: t.portrait } : {}) }]),
    );
    const { name, width, height, background, hideGrid, walls, fog } = seen.map;
    return {
      endedAt: now,
      rounds: this.round,
      map: { name, width, height, ...(background ? { background } : {}), ...(hideGrid ? { hideGrid } : {}), ...(walls ? { walls } : {}), ...(fog ? { fog } : {}) },
      tokens,
      clashes: fx.map((f) => {
        const at = this.clashes[f.id - 1].at;
        return { fx: f, at: Object.fromEntries(Object.entries(at).filter(([id]) => tokens[id])) };
      }),
    };
  }
}

/** A replay as read back from Firestore, checked enough to play: undefined if it isn't one. */
export function readReplay(raw: unknown): CombatReplay | undefined {
  const r = raw as Partial<CombatReplay> | undefined;
  if (!r || typeof r !== "object" || !r.map || !r.tokens || !Array.isArray(r.clashes) || !r.clashes.length) return undefined;
  return r as CombatReplay;
}

/**
 * The table the board draws while a replay plays: the saved map and fighters, everyone standing where
 * they were for the resolution playing (`upTo` of them have started), and the resolutions as combat
 * animations.
 */
export function replayTable(replay: CombatReplay, upTo: number): TableState {
  const tokens: Record<string, Token> = structuredClone(replay.tokens) as Record<string, Token>;
  const current = replay.clashes[Math.max(0, Math.min(upTo, replay.clashes.length) - 1)];
  for (const [id, p] of Object.entries(current?.at ?? {})) if (tokens[id]) Object.assign(tokens[id], p);
  const fx = replay.clashes.slice(0, upTo).map((c) => c.fx);
  return {
    map: { ...replay.map, id: "replay" },
    tokens,
    log: [],
    combat: {
      round: replay.rounds,
      order: [],
      turn: -1,
      phase: "resolve",
      movementLeft: 0,
      pages: {},
      decks: {},
      slots: [],
      counters: {},
      fx,
      fxSeq: fx.at(-1)?.id ?? 0,
    },
  };
}
