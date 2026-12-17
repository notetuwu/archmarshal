// The share server's front as a process of its own, seen from Archmarshal's side: it starts it (locked, server/locked.ts),
// answers what it asks (desk/), keeps it running, and gives it the folders it may read: those shared right now, the
// built page, and nothing else. What it may read is fixed when it starts, so when the shared folders change another one
// takes over the port, and the old one finishes what's under way (a film being watched, an upload) and ends.
import { endLocked, tell } from "../locked";
import { baseFor } from "./mail";
import { sharedPaths, startFront, type Front } from "./front-start";

let now: Front | null = null,
  port = 0;
/** One change at a time: started, replaced, ended. */
let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(work: () => Promise<T>): Promise<T> => {
  const run = line.then(work);
  line = run.catch(() => {});
  return run;
};
const leaving = new Set<Front>();
let beat: NodeJS.Timeout | undefined,
  retry: NodeJS.Timeout | undefined,
  falls = 0;

async function listen(f: Front, from: number, exact = false): Promise<number> {
  tell(f.child, { do: "listen", port: from, exact, base: baseFor() });
  const r = await f.wait("listen", 15_000);
  if (r.error) throw new Error(String(r.error));
  return Number(r.port);
}
/** Keeps an eye on the one that answers now: ended by itself, it's started again (later each time it keeps falling). */
function watch(f: Front) {
  const began = Date.now();
  const fell = () => {
    if (now !== f) return;
    now = null;
    falls = Date.now() - began > 10 * 60_000 ? 1 : falls + 1;
    console.error("[share] The share server's process ended by itself; starting it again.");
    again();
  };
  if (f.child.exitCode !== null || f.child.signalCode !== null) {
    fell();
    return;
  }
  f.child.once("exit", fell);
}
function again() {
  clearTimeout(retry);
  retry = setTimeout(
    () =>
      void inLine(async () => {
        if (now || !port) return;
        const f = await startFront();
        try {
          await listen(f, port, true);
        } catch (e) {
          await endLocked(f.child);
          throw e;
        }
        now = f;
        watch(f);
      }).catch((e) => {
        console.error("[share]", (e as Error).message);
        falls++;
        again();
      }),
    Math.min(60_000, 250 * 2 ** Math.min(falls, 9)),
  );
  retry.unref();
}

/** Starts the front, listening on `from` or the first free port after it: the port. */
export const openFront = (from: number): Promise<number> =>
  inLine(async () => {
    if (now) return port;
    clearTimeout(retry);
    const f = await startFront();
    try {
      port = await listen(f, from);
    } catch (e) {
      await endLocked(f.child);
      throw e;
    }
    now = f;
    falls = 0;
    watch(f);
    clearInterval(beat);
    // (One that hangs is ended, and so started again. Not after the computer slept: it's asked first.)
    let silent = 0;
    beat = setInterval(() => {
      if (!now) return;
      silent = Date.now() - now.heard > 12_000 ? silent + 1 : 0;
      if (silent > 3) {
        silent = 0;
        now.child.kill();
      } else tell(now.child, { do: "ping" });
    }, 10_000);
    beat.unref();
    return port;
  });

/** The shared folders may have changed: when the front can't read them all, or could read more, another takes over. */
export const renewFront = (): Promise<void> =>
  inLine(async () => {
    if (!now || now.may === sharedPaths().join("\n")) return;
    const f = await startFront(),
      old = now;
    old.leaving = true;
    now = null;
    leaving.add(old);
    old.child.once("exit", () => leaving.delete(old));
    try {
      const left = old.wait("leave", 5000).catch(() => endLocked(old.child));
      tell(old.child, { do: "leave" });
      await left;
      if (!port) throw new Error("Stopped meanwhile.");
      await listen(f, port, true);
      now = f;
      watch(f);
    } catch (e) {
      await endLocked(f.child);
      falls++;
      again();
      throw e;
    }
  });

/** The public address has changed: the front checks where a request comes from by it. */
export function tellBase(): void {
  if (now) tell(now.child, { do: "base", base: baseFor() });
}

/** Ends it, at once: every connection is cut, uploads under way are dropped. */
export const closeFront = (): Promise<void> => {
  // (Those first, not after what's in line: this is what Pause does.)
  clearInterval(beat);
  clearTimeout(retry);
  const was = [now, ...leaving].filter((f): f is Front => !!f);
  now = null;
  port = 0;
  const ended = Promise.all(
    was.map(async (f) => {
      await endLocked(f.child);
      await f.desk.gone();
    }),
  );
  return inLine(async () => {
    await ended;
    const late = now as Front | null;
    if (late) {
      now = null;
      port = 0;
      await endLocked(late.child);
      await late.desk.gone();
    }
  });
};
/** The front's process ids (tests). */
export const frontPids = () => [now, ...leaving].flatMap((f) => (f?.child.pid ? [f.child.pid] : []));
