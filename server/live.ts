// The built copy's Rebuild button (scripts/live.mjs, `rebuild`): only offered there, as `npm run dev` rebuilds by itself.
// The script runs apart from this server (it stops it and starts the new version); how it went is in data/live.json,
// which the page reads while it waits, and the page reloads once the new version answers.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { LiveView } from "../shared/live";
import { runStates } from "./runs";
import { DATA } from "./store";

const SCRIPT = process.env.ARCHMARSHAL_LIVE || "";
const STARTED = Date.now();

function view(): LiveView {
  let s: { commit?: string; rebuild?: LiveView["rebuild"] } = {};
  try {
    s = JSON.parse(fs.readFileSync(path.join(DATA, "live.json"), "utf8"));
  } catch {
    /* none yet */
  }
  return {
    live: !!SCRIPT && fs.existsSync(SCRIPT),
    commit: s.commit,
    started: STARTED,
    rebuild: s.rebuild,
    working: runStates().filter((r) => r.state === "working" || r.state === "waiting").length,
  };
}

export function handleLive(method: string, p: string, reply: (status: number, body: unknown) => void): boolean {
  if (p === "/api/live" && method === "GET") {
    reply(200, view());
    return true;
  }
  if (p === "/api/live/rebuild" && method === "POST") {
    const v = view();
    if (!v.live) {
      reply(400, { error: "Only the built copy rebuilds itself (npm run live)." });
      return true;
    }
    if (v.rebuild?.state === "building" && Date.now() - v.rebuild.at < 10 * 60_000) {
      reply(409, { error: "It's rebuilding already." });
      return true;
    }
    fs.mkdirSync(path.join(DATA, "logs"), { recursive: true });
    const log = fs.openSync(path.join(DATA, "logs", "live.log"), "a");
    spawn(process.execPath, [SCRIPT, "rebuild"], {
      cwd: path.dirname(path.dirname(SCRIPT)),
      detached: true,
      windowsHide: true,
      stdio: ["ignore", log, log],
    }).unref();
    fs.closeSync(log);
    reply(200, { ok: true });
    return true;
  }
  return false;
}
