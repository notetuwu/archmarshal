// Ending sessions: an ended one nobody watches is forgotten after a while, and every shell ends with the server.
import * as cp from "node:child_process";
import { sessions } from "./sessions";

/** An ended session with nobody watching is forgotten after this long. */
const FORGIVE = 600_000;

// An ended session nobody watches is forgotten after a while (a reloaded page that comes back for it sees it gone).
const reaper = setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions)
    if (!s.alive && s.clients.size === 0 && s.deadAt && now - s.deadAt > FORGIVE) sessions.delete(id);
}, 60_000);
reaper.unref?.();
/** Ends every shell (and what it started), for a server that's about to exit. On Windows not with the pty's own kill:
 *  that forks node-pty's helper with this program (in the installed app Archmarshal.exe, which started a whole second
 *  Archmarshal in its place), then closes the console, which can hang for ever; the old version stuck there and an
 *  update's swap waited on it for ever. taskkill ends the shells' trees, and their consoles go with them. */
export function endAllShells() {
  const list = [...sessions.values()];
  sessions.clear();
  if (process.platform !== "win32") {
    for (const s of list) {
      try {
        s.pty.kill();
      } catch {
        /* gone */
      }
    }
    return;
  }
  const pids = list
    .filter((s) => s.alive)
    .map((s) => s.pty.pid)
    .filter(Boolean);
  if (pids.length) {
    try {
      cp.spawnSync("taskkill", ["/T", "/F", ...pids.flatMap((p) => ["/PID", String(p)])], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5000,
      });
    } catch {
      /* gone */
    }
  }
}
// The shells end with the server (a rebuild, a stop); nothing of them is left running.
process.on("exit", endAllShells);
