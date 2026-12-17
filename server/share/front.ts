// The share server's front as a process of its own, seen from Archmarshal's side: it starts it (locked, server/locked.ts),
// answers what it asks (desk.ts), keeps it running, and gives it the folders it may read: those shared right now, the
// built page, and nothing else. What it may read is fixed when it starts, so when the shared folders change another one
// takes over the port, and the old one finishes what's under way (a film being watched, an upload) and ends.
import path from "node:path";
import fs from "node:fs";
import type { ChildProcess } from "node:child_process";
import { endLocked, startLocked, tell } from "../locked";
import { openDesk } from "./desk";
import { baseFor } from "./mail";
import { driveRoot, listShares, shareTarget } from "./store";
import { ownerShares } from "./access";

type OpenDesk = ReturnType<typeof openDesk>;
interface Front {
  child: ChildProcess;
  desk: OpenDesk;
  may: string;
  leaving: boolean;
  heard: number;
  wait: (did: string, ms: number) => Promise<any>;
}

/** The folders and files shared right now, as paths: what the front may read. (Not one inside another.) */
function sharedPaths(): string[] {
  const all = new Set<string>();
  for (const s of [...listShares(), ...ownerShares()]) {
    // (The owner's links for apps are shares of their folders.)
    try {
      const { full } = shareTarget(s);
      for (const p of [full, fs.realpathSync.native(full)]) all.add(p);
    } catch {
      /* gone, or not to be shared any more */
    }
  }
  const inside = (p: string, d: string) => p !== d && p.startsWith(d.endsWith(path.sep) ? d : d + path.sep);
  const top = [...all].filter((p) => ![...all].some((d) => inside(p, d))).sort();
  // (They're handed over in one variable, which Windows lets be so long: with hundreds of them, their drives instead.)
  if (top.join().length < 20_000) return top;
  return [
    ...new Set(
      [...listShares(), ...ownerShares()].flatMap((s) => {
        try {
          const r = driveRoot(s.drive);
          return [r, fs.realpathSync.native(r)];
        } catch {
          return [];
        }
      }),
    ),
  ].sort();
}

const CALLS = ["ask", "kept", "begin", "piece", "end", "drop"] as const;
async function startFront(): Promise<Front> {
  const shared = sharedPaths(),
    desk = openDesk(),
    dist = process.env.PORTAL_DIST ? path.resolve(process.env.PORTAL_DIST) : path.join(process.cwd(), "dist");
  const child = await startLocked("guest", { read: [dist, ...shared], memory: 512 });
  const waits = new Set<{ did: string; ok: (m: any) => void; no: (e: Error) => void }>();
  const f: Front = {
    child,
    desk,
    may: shared.join("\n"),
    leaving: false,
    heard: Date.now(),
    wait: (did, ms) =>
      new Promise((ok, no) => {
        const w = {
          did,
          ok: (m: any) => {
            clearTimeout(late);
            waits.delete(w);
            ok(m);
          },
          no: (e: Error) => {
            clearTimeout(late);
            waits.delete(w);
            no(e);
          },
        };
        const late = setTimeout(() => w.no(new Error("The share server's process doesn't answer.")), ms);
        waits.add(w);
      }),
  };
  child.on("message", (m: any) => {
    f.heard = Date.now();
    if (typeof m?.did === "string") {
      for (const w of [...waits]) if (w.did === m.did) w.ok(m);
      return;
    }
    if (m?.call === "log") {
      const [who, method, address, status] = m.args;
      desk.log(
        typeof who === "string" ? who.slice(0, 200) : null,
        String(method).slice(0, 10),
        String(address),
        Number(status),
      );
      return;
    }
    const id = m?.id,
      call = CALLS.find((c) => c === m?.call);
    if (!call || !Array.isArray(m.args)) return;
    (desk[call] as (...a: unknown[]) => Promise<unknown>)(...m.args).then(
      (value) => tell(child, { id, value }),
      // (Only an error written for a guest has a status: any other could say something of this computer.)
      (e) => {
        const status = (e as { status?: number }).status;
        if (!status) console.error("[share]", e);
        tell(child, { id, error: { status, message: status ? (e as Error).message : "Something went wrong." } });
      },
    );
  });
  child.once("exit", (code) => {
    for (const w of [...waits]) w.no(new Error(`The share server's process stopped (${code}).`));
    void desk.gone();
  });
  try {
    await f.wait("start", 30_000);
  } catch (e) {
    await endLocked(child);
    throw e;
  }
  return f;
}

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
