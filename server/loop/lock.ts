// One driver for a loop, whichever server process holds it: a lock file beside its state.
import fs from "node:fs";
import path from "node:path";
import { dirOf, type Entry } from "./base";

// One driver for a loop, whichever server process: the one that has it says so in a file, again every half minute.
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
export function lock(e: Entry): boolean {
  const file = path.join(dirOf(e.chatId), "driver.lock");
  try {
    const l = JSON.parse(fs.readFileSync(file, "utf8"));
    if (l.pid !== process.pid && Date.now() - l.at < 90_000 && alive(l.pid)) return false;
  } catch {
    /* nobody has it */
  }
  const write = () => {
    try {
      fs.mkdirSync(dirOf(e.chatId), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }));
    } catch {
      /* next time */
    }
  };
  write();
  e.beat = setInterval(write, 30_000);
  e.beat.unref();
  return true;
}
export function unlock(e: Entry) {
  clearInterval(e.beat);
  fs.rm(path.join(dirOf(e.chatId), "driver.lock"), () => {});
}
