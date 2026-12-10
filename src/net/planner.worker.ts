// The Enemy autopilot's Web Worker: plans turns and rounds, and plays encounter dry runs, away from
// the GM screen's main thread so the screen never freezes while it thinks (shared/plannerJobs.ts).
import { runJob, type PlanJob } from "../../shared/plannerJobs.ts";

self.onmessage = (e: MessageEvent<{ id: number; job: PlanJob }>) => {
  const { id, job } = e.data;
  try {
    const result = runJob(job, (done, partial) => {
      (self as unknown as Worker).postMessage({ id, progress: { done, partial } });
    });
    (self as unknown as Worker).postMessage({ id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
