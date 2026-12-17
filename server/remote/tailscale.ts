// Tailscale on this computer as Archmarshal sees it: installed, connected, its name, and whether it passes requests on
// here. The programs it uses can be swapped for stand-ins by tests (useTools).
import { execFile } from "node:child_process";
import fs from "node:fs";
import { openInBrowser } from "../desktop";

export const BIN = process.platform === "win32" ? "C:\\Program Files\\Tailscale\\tailscale.exe" : "tailscale";
export interface Tailscale {
  installed: boolean;
  state: string;
  name: string;
  serving: boolean;
}
// (The programs used, and how a page is opened: tests put stand-ins of their own here.)
/** The address answers from outside (through Tailscale, with its certificate). */
async function reaches(host: string): Promise<boolean> {
  try {
    return (await fetch(`https://${host}/api/remote/me`, { signal: AbortSignal.timeout(20_000) })).ok;
  } catch {
    return false;
  }
}
export let tools = { tailscale: [BIN], winget: ["winget"], open: openInBrowser, reaches, patience: 150_000 };
export function useTools(t: Partial<typeof tools>) {
  tools = { ...tools, ...t };
}
/** Tailscale on this computer: installed, signed in and connected (state "Running"), its name in the person's own
 *  network, and whether it passes requests on here: to `port`, this copy's page (0: wherever to). Another copy of
 *  Archmarshal on this computer may have set it up for itself, and isn't running now: the phone then gets a white page. */
export function tailscale(port = 0): Promise<Tailscale> {
  const [bin, ...pre] = tools.tailscale;
  const run = (args: string[]) =>
    new Promise<string | null>((done) =>
      execFile(bin, [...pre, ...args], { windowsHide: true, timeout: 8000 }, (e, out) =>
        done(out ? String(out) : e ? null : ""),
      ),
    );
  return Promise.all([run(["status", "--json"]), run(["serve", "status", "--json"])]).then(([status, serve]) => {
    const installed = status !== null || (bin === BIN && process.platform === "win32" && fs.existsSync(BIN));
    let state = "",
      name = "";
    try {
      const j = JSON.parse(status || "{}");
      state = String(j?.BackendState || "");
      name = String(j?.Self?.DNSName || "").replace(/\.$/, "");
    } catch {
      /* not running */
    }
    if (state !== "Running") name = "";
    // (Its own entry, on 443: the same config holds the Funnel for sharing Drive folders, on 8443, server/share/funnel/.)
    let serving = false;
    try {
      const to = name && JSON.parse(serve || "{}")?.Web?.[`${name}:443`]?.Handlers?.["/"]?.Proxy;
      serving = !!to && (!port || Number(new URL(String(to)).port) === port);
    } catch {
      /* no config */
    }
    return { installed, state, name, serving };
  });
}
