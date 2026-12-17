// SearXNG's shared pieces: its name, image and folders, the port it was given, and the set-up or start under way.
// The one place their state is kept; the other parts of server/searxng/ read and change it through these.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DATA } from "../store";

export const NAME = "archmarshal-searxng";
export const IMAGE = "searxng/searxng:latest";
/** Its settings (mounted into the container), and which port it was given when it was set up. */
export const DIR = path.join(DATA, "searxng"),
  STATE = path.join(DATA, "searxng.json");
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let kept: number | null = null;
export const port = () =>
  (kept ??= (() => {
    try {
      const p = Number(JSON.parse(fs.readFileSync(STATE, "utf8")).port);
      return p > 1023 && p < 65536 ? p : 0;
    } catch {
      return 0;
    }
  })());
/** Remembers the port it was given (null: read it from searxng.json again). */
export const setPort = (p: number | null) => {
  kept = p;
};
/** Where it answers once set up ("" before that). */
export const searxngUrl = () => (port() ? `http://127.0.0.1:${port()}` : "");
export const installed = () => !!port() && fs.existsSync(DIR);

/** The first port from `from` on that nothing on this computer listens on (other projects use ports too). */
export async function freePort(from: number): Promise<number> {
  for (let p = from; p < from + 200; p++) {
    const free = await new Promise<boolean>((resolve) => {
      const s = net.createServer();
      s.once("error", () => resolve(false));
      s.listen(p, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    if (free) return p;
  }
  throw new Error(`No free port from ${from} on.`);
}

/** Where a set-up or start is: the page shows these as steps (Docker installed, Docker running, SearXNG downloaded,
 *  running, answering). */
export type Stage = "docker-install" | "docker-start" | "pull" | "run" | "wait" | "remove";
export interface Job {
  action: "install" | "start" | "uninstall";
  step: string;
  stage?: Stage;
  done: boolean;
  error?: string;
}
export let job: Job | null = null;
/** Begins a new set-up, start or removal (the one shown in Settings). */
export const setJob = (j: Job) => (job = j);
