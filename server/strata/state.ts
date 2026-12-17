// What this server knows of Strata and keeps in one place: the answers it caches, and the job (a model being got
// or started) with its program.
import type { ChildProcess } from "node:child_process";
import type { CatalogModel } from "./catalog";
import { strata } from "./cli";
import type { Installed } from "./serving";

/** What Strata was asked lately and keeps being asked again (each emptied when it may have changed): its version, the
 *  models set up here (at most every 20 seconds), its catalog (every 10 minutes) and its data folder (once). */
export const cache: {
  version: string | null;
  installed: { at: number; models: Installed[] } | null;
  catalog: { at: number; models: CatalogModel[]; whole: boolean } | null;
  dataDir: string | null;
} = { version: null, installed: null, catalog: null, dataDir: null };

/** How a route answers: a status and a JSON body. */
export type Send = (status: number, body: unknown) => void;

// ---- Getting and running a model ----------------------------------------------------------------------------------------

/** `file`, `done`, `total`, `rate`: the file being downloaded now, its bytes here and in all, and bytes a second.
 *  A model is several files got one after the other: `nth` is which one this is, `allDone` the bytes of all of them
 *  here so far, `allTotal` the model's whole download as Strata's catalog gives it (0: not known). */
export interface Job {
  family: string;
  model: string;
  /** The model's own name (what Strata serves it as), when it was started by that. */ id?: string;
  phase: "running" | "paused" | "done" | "error";
  line: string;
  pct: number | null;
  file: string;
  done: number;
  total: number;
  rate: number;
  nth?: number;
  allDone?: number;
  allTotal?: number;
  log: string[];
  error: string;
  started: number;
  /** When it ended (done, failed or cancelled). */ ended?: number;
  /** Its download goes through the pacing proxy (strata-net.ts). */ proxied?: boolean;
  /** A build got from Hugging Face by Archmarshal itself (strata-hf.ts), not by Strata. */ hf?: {
    repo: string;
    file: string;
    dest: string;
    size: number;
  };
}
// (Kept on globalThis, so a server that loads this file again while developing still knows the download under way.)
export const live: {
  job: Job | null;
  child: ChildProcess | null;
  /** Stops Archmarshal's own download of a build. */ abort?: AbortController;
  watch?: ReturnType<typeof setInterval>;
  /** A stop under way since then (0: none). */ stopping?: number;
  /** The model last seen served, for a moment its list doesn't answer. */ lastServed?: string;
} = ((globalThis as any).__strataJob ||= { job: null, child: null });
/** The job ends: done, or failed with this error ("Cancelled" for one stopped on purpose). */
export function endJob(job: Job, error = "") {
  job.phase = error ? "error" : "done";
  if (error) job.error = error;
  job.rate = 0;
  job.ended = Date.now();
}
/** `strata launch --stop`, said as "Stopping" meanwhile by every view. */
export async function stopServed(ms = 200_000) {
  live.stopping = Date.now();
  try {
    return await strata(["launch", "--stop"], ms);
  } finally {
    live.stopping = 0;
  }
}
