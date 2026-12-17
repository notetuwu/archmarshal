// One front process started (locked, server/locked.ts) with the folders it may read, its desk answering what it asks.
import path from "node:path";
import fs from "node:fs";
import type { ChildProcess } from "node:child_process";
import { endLocked, startLocked, tell } from "../locked";
import { openDesk } from "./desk";
import { driveRoot, listShares, shareTarget } from "./store";
import { ownerShares } from "./access";
type OpenDesk = ReturnType<typeof openDesk>;
export interface Front {
  child: ChildProcess;
  desk: OpenDesk;
  may: string;
  leaving: boolean;
  heard: number;
  wait: (did: string, ms: number) => Promise<any>;
}

/** The folders and files shared right now, as paths: what the front may read. (Not one inside another.) */
export function sharedPaths(): string[] {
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
export async function startFront(): Promise<Front> {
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
