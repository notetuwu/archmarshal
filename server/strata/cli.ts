// Strata's command, `strata`, found and run hidden (its exit code and what it printed), and where it serves.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSettings } from "../store";

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const strataUrl = () => readSettings().ai.strataUrl;
/** The context a model is started with, in tokens: the one chosen in the settings (128k unless changed). Measured on
 *  an RTX 4090 with Qwen4 Balanced and one request at a time: 128k costs about 90 of the model's 10,240 parts their
 *  place on the card (they go to RAM) and about 3 GB more RAM than 32k, with no loss of speed on a short answer. */
export const strataContext = () => readSettings().ai.strataCtx;
/** The context the model being served was started with (0: nothing is served, or the server doesn't say). */
export const servedContext = () =>
  fetch(`${strataUrl()}/health`, { signal: AbortSignal.timeout(800) })
    .then((r) => r.json())
    .then(
      (d: any) => Number(d?.max_context) || 0,
      () => 0,
    );
/** Only a Strata at a local address is started or stopped from here: another address may be another machine. */
export const localPort = () => {
  const m = strataUrl().match(/^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)$/);
  return m ? Number(m[1]) : 0;
};

// ---- The program ------------------------------------------------------------------------------------------------------

/** Strata's command where its installer puts it, or null if it isn't installed. */
export function strataBin(): string | null {
  const isFile = (p: string) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };
  const places =
    process.platform === "win32"
      ? [
          path.join(
            process.env.STRATA_DATA_DIR || path.join(process.env.LOCALAPPDATA || "", "Strata"),
            "terminal",
            "current",
            "bin",
            "strata.cmd",
          ),
        ]
      : [path.join(os.homedir(), ".local", "bin", "strata"), "/usr/local/bin/strata", "/opt/homebrew/bin/strata"];
  return places.find(isFile) || null;
}

/** Starts `strata` with these arguments, hidden. Every argument is a plain word checked by the caller (no spaces or
 *  quotes), which is what lets the Windows command line be put together here: a .cmd can only be run through cmd.exe. */
export function spawnStrata(args: string[], more: Record<string, string> = {}): ChildProcess {
  const bin = strataBin();
  if (!bin) throw new Error("Strata isn't installed.");
  const env = { ...process.env, NO_COLOR: "1", PYTHONUTF8: "1", ...more };
  if (process.platform === "win32")
    return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `""${bin}" ${args.join(" ")}"`], {
      windowsHide: true,
      windowsVerbatimArguments: true,
      env,
    });
  return spawn(bin, args, { env });
}

/** Runs `strata` to its end: its exit code and what it printed. */
export function strata(args: string[], ms = 30_000): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawnStrata(args);
    } catch (e) {
      return resolve({ code: -1, out: "", err: errMsg(e) });
    }
    let out = "",
      err = "";
    const timer = setTimeout(() => {
      err ||= "Strata took too long to answer.";
      killTree(child);
    }, ms);
    child.stdout?.on("data", (c: Buffer) => {
      out += c.toString("utf8");
    });
    child.stderr?.on("data", (c: Buffer) => {
      err += c.toString("utf8");
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: errMsg(e) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, out, err });
    });
  });
}
/** The JSON object a `--output json` command prints (its last line that is one). */
export function jsonOf(out: string): any {
  for (const line of out.trim().split(/\r?\n/).reverse()) {
    try {
      const d = JSON.parse(line);
      if (d && typeof d === "object") return d;
    } catch {
      /* not that line */
    }
  }
  return null;
}
/** Ends a process and everything it started (on Windows `strata.cmd` is cmd.exe starting Python). */
export function killTree(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === "win32")
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on(
      "error",
      () => {},
    );
  else child.kill();
}

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
