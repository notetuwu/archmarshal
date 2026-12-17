// The programs behind an address on this computer, for stopping an app: found by the port, ended by process id.
import { execFile } from "node:child_process";
import type { LiveApp } from "../../apps/app";
import { forget, manifestOf } from "../../apps/registry";
import { proxyPorts } from "../../proxy";
import { ports } from "../../share";
import { Refused } from "../where";
import { LOCAL, portOf, sleep } from "./helpers";

// ---- The programs behind an address (for stopping one) -------------------------------------------------------------

const exec = (file: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(file, args, { timeout: 15_000, windowsHide: true, maxBuffer: 8 << 20 }, (err, out) =>
      err ? reject(err) : resolve(String(out)),
    ),
  );

/** How the programs on this computer are looked at and ended; tests put their own in. */
export const system = {
  /** The processes that listen on a port of this computer (by id). */
  listeners: async (port: number): Promise<number[]> => {
    if (process.platform === "win32") {
      const out = await exec("netstat", ["-ano", "-p", "TCP"]).catch(() => "");
      const pids = out
        .split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/))
        .filter((w) => /^TCP$/i.test(w[0]) && w[1]?.endsWith(`:${port}`) && /LISTEN/i.test(w[3] || ""))
        .map((w) => Number(w[4]));
      return [...new Set(pids.filter((p) => p > 0))];
    }
    const out = await exec("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).catch(() => "");
    return [
      ...new Set(
        out
          .split(/\s+/)
          .map(Number)
          .filter((p) => p > 0),
      ),
    ];
  },
  /** A process's program ("node.exe"), or "" when it can't be told. */
  nameOf: async (pid: number): Promise<string> => {
    if (process.platform === "win32")
      return (
        (await exec("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]).catch(() => "")).match(
          /^"([^"]+)"/m,
        )?.[1] || ""
      );
    return (await exec("ps", ["-p", String(pid), "-o", "comm="]).catch(() => "")).trim();
  },
  /** Ends a process and what it started, by its id. */
  end: async (pid: number): Promise<void> => {
    if (process.platform === "win32") {
      await exec("taskkill", ["/PID", String(pid), "/T", "/F"]);
      return;
    }
    process.kill(pid, "SIGTERM");
  },
};

/** The one program that answers at an app's address on this computer: its id and name. Refused when it can't be told
 *  for sure, or is Archmarshal itself. */
export async function programAt(a: LiveApp): Promise<{ pid: number; name: string } | null> {
  if (!LOCAL.test(a.url))
    throw new Refused(`${a.name} runs at ${a.url}, not on this computer: it can't be stopped from here.`);
  const port = portOf(a.url);
  if (!port || port === ports.api || proxyPorts().has(port))
    throw new Refused(`${a.url} is Archmarshal's own address: nothing is stopped there.`);
  const pids = await system.listeners(port);
  if (!pids.length) return null;
  if (pids.length > 1)
    throw new Refused(
      `More than one program listens at ${a.url} (processes ${pids.join(", ")}), so which one is ${a.name} can't be told: nothing is stopped. The user can stop it themselves.`,
    );
  const pid = pids[0];
  if (pid === process.pid || pid === process.ppid || pid <= 4)
    throw new Refused(`What answers at ${a.url} is Archmarshal itself or the system: it isn't stopped.`);
  return { pid, name: (await system.nameOf(pid)) || "a program" };
}

/** Ends the program and waits until the app stops answering (ten seconds at most). */
export async function endAt(a: LiveApp, was: { pid: number }) {
  const now = await programAt(a);
  if (!now) return;
  if (now.pid !== was.pid)
    throw new Refused(
      `Another program answers at ${a.url} now (process ${now.pid}, not ${was.pid}): nothing was stopped. Ask the user again.`,
    );
  try {
    await system.end(now.pid);
  } catch (e) {
    throw new Refused(`It couldn't be ended (${(e as Error).message.split("\n")[0]}).`);
  }
  forget(a.url);
  for (const t0 = Date.now(); Date.now() - t0 < 10_000;) {
    if (!(await manifestOf(a.url, true)).manifest) return;
    await sleep(250);
  }
}
