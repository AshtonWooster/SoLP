// The jobs the autopilot's Web Worker runs (src/net/planner.worker.ts), as plain data in and out, so
// the same code runs in the worker, in tests, and on the GM screen when a browser has no workers.
import { planRound, planTurn, type Behavior, type PlanOptions, type RoundPlan, type TurnPlan } from "./autopilot.ts";
import { dryRun, type DryRunInput, type DryRunResult } from "./dryRun.ts";
import { contextFrom, type PlanData } from "./plannerData.ts";
import type { TableState, Token } from "./types.ts";

/** PlanOptions without the function (behaviours come as a record by token id). */
export type JobOptions = Omit<PlanOptions, "behaviorOf">;

export type PlanJob =
  | { kind: "turn"; table: TableState; data: PlanData; tokenId: string; behaviors: Record<string, Behavior | undefined>; opts: JobOptions }
  | { kind: "round"; table: TableState; data: PlanData; behaviors: Record<string, Behavior | undefined>; opts: JobOptions }
  | { kind: "dryRun"; input: DryRunInput };

export type JobResult<J extends PlanJob> = J extends { kind: "turn" } ? TurnPlan | undefined : J extends { kind: "round" } ? RoundPlan | undefined : DryRunResult;

export function runJob(job: PlanJob, progress?: (done: number, partial: DryRunResult) => boolean | void): TurnPlan | RoundPlan | DryRunResult | undefined {
  if (job.kind === "dryRun") return dryRun(job.input, progress);
  const ctx = contextFrom(job.data);
  const behaviorOf = (t: Token) => job.behaviors[t.id];
  const opts: PlanOptions = { walls: job.data.flags.wallsBlockMovement, lineOfSight: job.data.flags.lineOfSight, ...job.opts, behaviorOf };
  if (job.kind === "turn") return planTurn(job.table, job.tokenId, job.behaviors[job.tokenId], ctx, opts);
  return planRound(job.table, behaviorOf, ctx, opts);
}
