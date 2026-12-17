// What every part of a loop shares: its limits, the errors that end a driver, a loop's state as the server keeps it
// (Entry, Mine), and small helpers for text and waiting.
import path from "node:path";
import type { LoopState, LoopStatus } from "../../shared/loop";
import type { Picture } from "../../shared/types";
import { DATA } from "../store";

export const LOOPS = path.join(DATA, "loops");
/** While it's one of these, a driver is (or should be) at work on it. */
export const ACTIVE: LoopStatus[] = ["planning", "building", "checking", "judging", "waiting", "holding"];
/** The ones that count as work, for the minutes. */
export const WORKING: LoopStatus[] = ["planning", "building", "checking", "judging"];
/** (For trying it out: every wait is divided by this.) */
export const PACE = Math.max(1, Number(process.env.LOOP_PACE) || 1);
/** Strata crawls below this many tokens a second, or with more than this many megabytes a second over the bus. */
export const SLOW_TOK = 12,
  BUS_MB = 4000;

/** Stopped from outside (the person's stop or pause, the server going down): the state says which; nothing to add. */
export class Stopped extends Error {
  constructor() {
    super("Stopped");
  }
}
/** It can't go on. */
export class Failed extends Error {}

/** What only this file needs of a loop, beside the chat's own LoopState. */
export interface Mine {
  /** The builder's model. */
  model: string;
  /** The pictures sent with the ask: given to the builder with its first round. */
  images?: Picture[];
  /** The person's notes that the builder hasn't been given yet. */
  says: string[];
  /** Where the open round is: a loop that's taken up again goes on from here. */
  phase?: "build" | "check" | "judge";
  /** The copy's commit when the open round began. */
  head?: string;
  /** The builder called loop_done this round, with this summary. */
  saidDone?: string;
  /** The items the builder says are met. */
  claims: Record<string, boolean>;
  /** After each verdict: which items were still open (their ids, joined). Three the same in a row: it stalls. */
  opens: string[];
  /** The round that is told to change its approach, and why; `stuck`: that didn't help either. */
  nudge?: { round: number; why: string };
  stuck?: string;
  /** The person changed the list since the judge last looked; `looked`: the builder used its browser since. */
  edited?: boolean;
  looked?: boolean;
  /** When this loop last restarted Strata. */
  strataRestart?: number;
  /** The person said how many rounds at the most (else a small task gets few). */
  roundsGiven?: boolean;
  /** How the project's page was before the first round, when it could be looked at then (`based`: that was tried):
   *  what its console said, and what was measurably wrong with its looks (each finding with its number, by the finding
   *  without its numbers). Only what's new or worse since is the work's. */
  based?: boolean;
  before?: { errors: string[]; looks: Record<string, number> };
  /** How many verdicts in a row left items open only for want of proof; `finished`: it looks done (see `arguing`). */
  proof?: number;
  finished?: boolean;
}

/** A loop that this server knows: the chat's state as it is now (what's on disk is a copy of it), and its driver. */
export interface Entry {
  chatId: string;
  loop: LoopState;
  mine: Mine;
  driving: boolean;
  ctrl?: AbortController;
  /** Its driver, until it has ended. */
  over?: Promise<void>;
  /** The ports of this computer that something listened on before the open round's turn (null: not known). */
  portsBefore?: Set<string> | null;
  /** Since when the minutes count (0: they don't). */
  workSince: number;
  /** Its open round was cut off by the server stopping. */
  cut?: boolean;
  /** Strata crawls: why. It waits before the next call to the model. */
  crawl?: string;
  /** The minutes ran out during a turn, which was stopped for it. */
  timeUp?: boolean;
  /** What the last checks wrote, in full length, for the judge. */
  outputs?: Record<string, string>;
  beat?: ReturnType<typeof setInterval>;
}

export const dirOf = (chatId: string) => path.join(LOOPS, chatId.replace(/[^\w-]/g, ""));
export const cutTo = (s: string, n: number) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
export const tail = (s: string, n: number) => (s.length > n ? `…${s.slice(-n)}` : s);
export const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    if (signal?.aborted) return fail(new Stopped());
    const stop = () => {
      clearTimeout(t);
      fail(new Stopped());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      done();
    }, ms / PACE);
    signal?.addEventListener("abort", stop, { once: true });
  });
