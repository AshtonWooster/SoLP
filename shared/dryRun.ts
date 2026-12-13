// Encounter dry run: the Enemy autopilot plays a prepared encounter against the party's real sheets a
// few hundred times, both sides, to see how hard it is before the session. Players' characters play a
// behaviour the GM picks (Balanced by default), with hands dealt at random every fight. Runs in the
// GM's browser (a Web Worker, src/net/planner.ts): nothing is saved and nothing is sent. A balance
// check, not a prediction.
import { hostile } from "./teams.ts";
import type { Loadout } from "./combat.ts";
import { planTurn, stepActions, type Behavior } from "./autopilot.ts";
import { activeToken, applyAction, seatPlayer, type SeatProfile } from "./engine.ts";
import { withRolls } from "./id.ts";
import { contextFrom, type PlanData } from "./plannerData.ts";
import { seededRandom } from "./random.ts";
import type { Actor } from "./core.ts";
import type { SpawnData, TableState, Token } from "./types.ts";
import type { Wall } from "./walls.ts";

export interface DryRunInput {
  map: { width: number; height: number; walls?: Wall[] };
  /** The party: each player's token values and loadout, from their sheet. */
  party: { uid: string; profile: SeatProfile; loadout: Loadout }[];
  /** Every copy in the encounter, where it stands, and its behaviour. */
  enemies: { templateId: string; spawn: SpawnData; x: number; y: number; behavior?: Behavior }[];
  /** How the party plays. */
  playerBehavior: Behavior;
  fights: number;
  /** A fight still going after this many rounds counts as unfinished. */
  maxRounds?: number;
  seed?: number;
  data: Omit<PlanData, "loadouts">;
}

export interface DryRunResult {
  fights: number;
  partyWins: number;
  enemyWins: number;
  unfinished: number;
  /** How many fights ended on each round (index = round). */
  rounds: number[];
  /** By name: fights each character was Knocked Out in, and the damage they dealt on average. */
  characters: { name: string; side: "party" | "enemy"; knockedOut: number; dealt: number }[];
  /** Players Knocked Out per fight, on average. */
  partyDowns: number;
  ms: number;
}

const GM: Actor = { uid: "dry-run", role: "gm", displayName: "Dry run" };

/** The starting table: the party on the left, the encounter where the GM put it. */
export function dryRunTable(input: DryRunInput): { table: TableState; loadouts: Record<string, Loadout>; behaviors: Record<string, Behavior | undefined> } {
  const table: TableState = { map: { id: "dry-run", name: "Dry run", width: input.map.width, height: input.map.height, ...(input.map.walls ? { walls: input.map.walls } : {}) }, tokens: {}, log: [] };
  const loadouts: Record<string, Loadout> = {};
  const behaviors: Record<string, Behavior | undefined> = {};
  const data: PlanData = { ...input.data, loadouts };
  const ctx = contextFrom(data);
  input.party.forEach((p, i) => {
    seatPlayer(table, { uid: p.uid, role: "player", displayName: p.profile.name }, p.profile);
    const t = Object.values(table.tokens).find((x) => x.ownerId === p.uid)!;
    t.x = Math.min(input.map.width - 1, 1 + Math.floor(i / input.map.height));
    t.y = i % input.map.height;
    loadouts[t.id] = p.loadout;
  });
  for (const e of input.enemies) {
    const had = new Set(Object.keys(table.tokens));
    applyAction(table, { type: "spawnEnemy", templateId: e.templateId, template: e.spawn, x: e.x, y: e.y }, GM, ctx);
    const id = Object.keys(table.tokens).find((k) => !had.has(k));
    if (id) behaviors[id] = e.behavior;
  }
  return { table, loadouts, behaviors };
}

/** Plays the fights. `progress` hears after each fight; return false from it to stop early. */
export function dryRun(input: DryRunInput, progress?: (done: number, partial: DryRunResult) => boolean | void): DryRunResult {
  const started = Date.now();
  const { table: base, loadouts, behaviors } = dryRunTable(input);
  const ctx = contextFrom({ ...input.data, loadouts });
  const maxRounds = Math.max(2, Math.min(20, input.maxRounds ?? 10));
  const ids = Object.keys(base.tokens);
  const party = (t: TableState) => Object.values(t.tokens).filter((x) => x.side === "player");
  // Everyone the party fights (shared/teams.ts): with no teams, the enemies.
  const foes = (t: TableState) => Object.values(t.tokens).filter((x) => x.side !== "player" && hostile(t, { side: "player" }, x));
  const down = (list: Token[]) => list.length > 0 && list.every((x) => x.status?.knockedOut);
  const result: DryRunResult = { fights: 0, partyWins: 0, enemyWins: 0, unfinished: 0, rounds: [], characters: [], partyDowns: 0, ms: 0 };
  const per: Record<string, { name: string; side: "party" | "enemy"; knockedOut: number; dealt: number }> = Object.fromEntries(
    Object.values(base.tokens).map((t) => [t.id, { name: t.name, side: t.side === "player" ? ("party" as const) : ("enemy" as const), knockedOut: 0, dealt: 0 }]),
  );
  const finish = () => {
    const n = Math.max(1, result.fights);
    result.characters = Object.values(per).map((c) => ({ ...c, dealt: Math.round((c.dealt / n) * 10) / 10 }));
    result.partyDowns = Math.round((Object.values(per).filter((c) => c.side === "party").reduce((a, c) => a + c.knockedOut, 0) / n) * 100) / 100;
    result.ms = Date.now() - started;
    return { ...result, rounds: [...result.rounds], characters: result.characters };
  };
  const seed = input.seed ?? 1;
  for (let f = 0; f < Math.max(1, Math.min(1000, input.fights)); f++) {
    const table: TableState = structuredClone(base);
    const rng = seededRandom(seed * 100003 + f * 7919);
    withRolls(
      (sides) => 1 + Math.floor(rng() * Math.max(1, sides)),
      () => {
        applyAction(table, { type: "startCombat", tokenIds: ids }, GM, ctx);
        for (let steps = 0; steps < 400 && table.combat && table.combat.round <= maxRounds; steps++) {
          if (down(party(table)) || down(foes(table))) break;
          const active = activeToken(table);
          if (!active) break;
          const b = active.side === "player" ? input.playerBehavior : behaviors[active.id];
          const plan = table.combat.phase === "actions" ? planTurn(table, active.id, b, ctx, { fast: true, samples: 2, seed: seed + f * 31 + steps, walls: input.data.flags.wallsBlockMovement, lineOfSight: input.data.flags.lineOfSight }) : undefined;
          const turn = `${table.combat.round}:${table.combat.turn}`;
          for (const step of plan?.steps ?? [{ kind: "end" as const, reason: "" }]) {
            if (step.kind === "switch") continue;
            for (const a of stepActions(step, active.id)) {
              try {
                applyAction(table, a, GM, ctx);
              } catch {
                if (a.type === "aim") applyAction(table, { type: "clearAim" }, GM, ctx);
                break;
              }
            }
          }
          // A turn that didn't end by itself (a step was refused): end it.
          if (table.combat && `${table.combat.round}:${table.combat.turn}` === turn) {
            try {
              applyAction(table, { type: "endTurn" }, GM, ctx);
            } catch {
              break;
            }
          }
        }
      },
    );
    result.fights++;
    const partyDown = down(party(table));
    const foesDown = down(foes(table));
    if (foesDown && !partyDown) result.partyWins++;
    else if (partyDown) result.enemyWins++;
    else result.unfinished++;
    const r = table.combat?.round ?? maxRounds;
    result.rounds[r] = (result.rounds[r] ?? 0) + 1;
    for (const t of Object.values(table.tokens)) {
      const p = per[t.id];
      if (!p) continue;
      if (t.status?.knockedOut) p.knockedOut++;
      p.dealt += table.combat?.tally?.[t.id]?.dealt ?? 0;
    }
    if (progress && progress(result.fights, finish()) === false) break;
  }
  return finish();
}
