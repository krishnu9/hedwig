import { workerAlive } from "@/lib/health";

/** Shown where someone waits for background work, so a stopped worker does not look like a slow one. */
export async function WorkerNotice() {
  if (await workerAlive()) return null;
  return <div className="problem" role="alert"><p>The part of the app that does this work is not running, so this is waiting. It continues by itself once the worker is started.</p></div>;
}
