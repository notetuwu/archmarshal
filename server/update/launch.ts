// Starting programs for an update: one that outlives this one (the installer, the swap script), one waited for, and
// a path quoted for a script.
import { spawn } from "node:child_process";
import os from "node:os";

/** Starts a program on its own, so it keeps running when this one exits. */
export const launch = (file: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    // On Windows a program started straight from here, detached or not, ended with this one before it got going (seen:
    // the swap script never ran, and the update hung at "Installing"); started by cmd's \`start\` it keeps going. The
    // command line is written out whole (/s: cmd takes off only the outer quotes), so paths with spaces stay whole.
    const child =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/d", "/s", "/c", `"start "" /b ${[file, ...args].map((a) => `"${a}"`).join(" ")}"`], {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
            windowsVerbatimArguments: true,
            cwd: os.tmpdir(),
          })
        : spawn(file, args, { detached: true, stdio: "ignore", cwd: os.tmpdir() });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });

export const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ended with ${code}`))));
  });

export const q = (s: string) => `'${s.replace(/'/g, process.platform === "win32" ? "''" : `'\\''`)}'`;
