// Runs the Enemy autopilot's jobs (shared/plannerJobs.ts) in a Web Worker, so planning never freezes
// the GM screen. Turns and rounds share one worker, and a newer ask for the same kind makes the older
// answer stale. A dry run gets a worker of its own, so Stop can end it at once. Where a browser has
// no workers, jobs run here instead, just after the next paint.
import type { DryRunInput, DryRunResult } from "../../shared/dryRun.ts";
import { runJob, type PlanJob } from "../../shared/plannerJobs.ts";
import type { RoundPlan, TurnPlan } from "../../shared/autopilot.ts";

type Msg = { id: number; result?: unknown; error?: string; progress?: { done: number; partial: DryRunResult } };

const makeWorker = (): Worker | undefined => {
  try {
    return typeof Worker === "undefined" ? undefined : new Worker(new URL("./planner.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return undefined;
  }
};

let shared: Worker | undefined;
let seq = 0;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function sharedWorker(): Worker | undefined {
  if (shared) return shared;
  shared = makeWorker();
  if (shared) {
    shared.onmessage = (e: MessageEvent<Msg>) => {
      const w = waiting.get(e.data.id);
      if (!w || e.data.progress) return;
      waiting.delete(e.data.id);
      if (e.data.error) w.reject(new Error(e.data.error));
      else w.resolve(e.data.result);
    };
    shared.onerror = () => {
      for (const w of waiting.values()) w.reject(new Error("The autopilot stopped."));
      waiting.clear();
      shared?.terminate();
      shared = undefined;
    };
  }
  return shared;
}

function run(job: PlanJob): Promise<unknown> {
  const w = sharedWorker();
  if (!w) return new Promise((resolve, reject) => setTimeout(() => { try { resolve(runJob(job)); } catch (err) { reject(err); } }, 30));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, job });
  });
}

export const planTurnAsync = (job: Extract<PlanJob, { kind: "turn" }>) => run(job) as Promise<TurnPlan | undefined>;
export const planRoundAsync = (job: Extract<PlanJob, { kind: "round" }>) => run(job) as Promise<RoundPlan | undefined>;

/** Starts a dry run; `stop` ends it at once (its worker is thrown away). */
export function startDryRun(input: DryRunInput, onProgress: (done: number, partial: DryRunResult) => void): { done: Promise<DryRunResult | undefined>; stop: () => void } {
  const w = makeWorker();
  if (!w) {
    let stopped = false;
    const done = new Promise<DryRunResult | undefined>((resolve) =>
      setTimeout(() => resolve(runJob({ kind: "dryRun", input }, (n, partial) => {
        onProgress(n, partial);
        return !stopped;
      }) as DryRunResult), 30),
    );
    return { done, stop: () => void (stopped = true) };
  }
  let settle: (v: DryRunResult | undefined) => void = () => {};
  let last: DryRunResult | undefined;
  const done = new Promise<DryRunResult | undefined>((resolve) => (settle = resolve));
  w.onmessage = (e: MessageEvent<Msg>) => {
    if (e.data.progress) {
      last = e.data.progress.partial;
      onProgress(e.data.progress.done, e.data.progress.partial);
      return;
    }
    w.terminate();
    settle(e.data.error ? last : (e.data.result as DryRunResult));
  };
  w.onerror = () => {
    w.terminate();
    settle(last);
  };
  w.postMessage({ id: 1, job: { kind: "dryRun", input } });
  return {
    done,
    stop: () => {
      w.terminate();
      settle(last);
    },
  };
}
