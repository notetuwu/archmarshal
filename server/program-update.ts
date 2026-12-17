// The Update button of a local model program (Strata: server/strata.ts, Ollama: server/ollama.ts): what's installed and
// what's newer, why not now, and the one update under way. While it runs, `settled` holds back whoever would ask the
// program for something, so nothing is started into it or cut off.
import type { ProgramUpdateStatus } from "../shared/program-update";

export interface Versions {
  installed: string;
  latest: string;
  newer: boolean;
}
export interface Updatable {
  /** A key of its own: the job is kept under it. */
  key: string;
  managed(): boolean;
  canRun: boolean;
  command: string;
  /** The version installed (asked even when the latest can't be). */
  installed(): Promise<string>;
  /** The installed version against the official source's latest. Throws when that can't be asked. */
  versions(): Promise<Versions>;
  /** Why it can't be updated now; "" when it can. */
  blocked(): Promise<string>;
  /** Updates it, telling how far it is. Throws with what went wrong. */
  update(tell: (step: string, pct: number | null) => void): Promise<void>;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Job = ProgramUpdateStatus["job"];
const KEEP = 3600_000,
  KEEP_FAILED = 60_000;
const idle = (): Job => ({ phase: "idle", step: "", pct: null, error: "" });

export function programUpdate(it: Updatable) {
  // (Kept on globalThis, so a server that loads this file again while developing still knows the update under way.)
  const all: Record<string, { job: Job; over: Promise<void> }> = ((globalThis as any).__programUpdates ||= {});
  const live = (all[it.key] ||= { job: idle(), over: Promise.resolve() });
  let cache: { at: number; value: Versions | null; error: string } | null = null;
  const running = () => live.job.phase === "running";

  async function versions(fresh: boolean) {
    if (!fresh && cache && Date.now() - cache.at < (cache.value ? KEEP : KEEP_FAILED)) return cache;
    try {
      cache = { at: Date.now(), value: await it.versions(), error: "" };
    } catch (e) {
      cache = { at: Date.now(), value: null, error: errMsg(e).slice(0, 300) };
    }
    return cache;
  }

  return {
    running,
    /** Resolves once no update is under way (at once when none is); rejects when `signal` stops the wait. */
    async settled(signal?: AbortSignal): Promise<void> {
      if (!running()) return;
      if (signal?.aborted) throw new Error("Stopped");
      await Promise.race([
        live.over,
        new Promise<never>((_, no) =>
          signal?.addEventListener("abort", () => no(new Error("Stopped")), { once: true }),
        ),
      ]);
    },
    async status(fresh = false): Promise<ProgramUpdateStatus> {
      const managed = it.managed();
      const base = { managed, canRun: it.canRun, command: it.command };
      // (While it's being replaced it isn't asked anything: the last answer stands.)
      if (!managed || running())
        return {
          ...base,
          job: { ...live.job },
          installed: cache?.value?.installed || "",
          latest: cache?.value?.latest || "",
          newer: cache?.value?.newer ?? null,
          checkError: "",
          blocked: "",
        };
      const [v, blocked] = await Promise.all([versions(fresh), it.blocked().catch(errMsg)]);
      return {
        ...base,
        job: { ...live.job },
        installed: v.value?.installed || (await it.installed().catch(() => "")),
        latest: v.value?.latest || "",
        newer: v.value?.newer ?? null,
        checkError: v.error,
        blocked,
      };
    },
    /** Starts the update in the background; "" when it started (or already runs), else why not. */
    async start(): Promise<string> {
      if (running()) return "";
      if (!it.managed()) return "It isn't installed on this computer.";
      if (!it.canRun) return `Run this in a terminal: ${it.command}`;
      let finish = () => {};
      // (Marked as running before looking whether it may: whatever asks meanwhile already waits.)
      live.over = new Promise<void>((done) => {
        finish = done;
      });
      const job: Job = (live.job = { ...idle(), phase: "running", step: "Checking…" });
      const why = await it.blocked().catch(errMsg);
      if (why) {
        live.job = idle();
        finish();
        return why;
      }
      void (async () => {
        try {
          await it.update((step, pct) => {
            if (step) job.step = step.slice(0, 300);
            job.pct = pct;
          });
          Object.assign(job, { phase: "done", step: "", pct: null });
        } catch (e) {
          Object.assign(job, { phase: "error", step: "", pct: null, error: errMsg(e).slice(0, 600) });
        } finally {
          cache = null;
          finish();
        }
      })();
      return "";
    },
  };
}
