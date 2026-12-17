// Tailscale as the sharing setup sees it: its status and Funnel's target port, the tools it runs (swapped in tests),
// and the small steps every part uses (waiting for a state, ending Funnel on its port).
import { execFile } from "node:child_process";
import fs from "node:fs";
import { openInBrowser } from "../../desktop";
import { ports, SHARE_MARK } from "../server";
/** The public port Funnel opens for the share server. (443 is the phone's, tailnet only, server/remote/: Funnel
 *  must never be switched on there, nor that serve touched.) */
export const FUNNEL_PORT = 8443;
const BIN = process.platform === "win32" ? "C:\\Program Files\\Tailscale\\tailscale.exe" : "tailscale";
export type Step = "check" | "install" | "signin" | "enable" | "verify" | "done" | "failed";
export interface FunnelSetup {
  step: Step;
  link?: string;
  error?: string;
  at: number;
}
export const LONG = 15 * 60_000;
// (Tailscale's own link for switching HTTPS on can land on its sign-in page instead. Its DNS page has the switch.)
export const HTTPS_PAGE = "https://login.tailscale.com/admin/dns";
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The address answers (through Tailscale, with its certificate) and what answers is the share server — not the
 *  phone's Archmarshal on 443 or anything else: the share server marks every answer (server.ts's SHARE_MARK). */
async function reaches(origin: string): Promise<boolean> {
  try {
    const r = await fetch(`${origin}/`, { signal: AbortSignal.timeout(20_000) });
    return r.ok && r.headers.get(SHARE_MARK) === "1";
  } catch {
    return false;
  }
}
export let tools = { tailscale: [BIN], winget: ["winget"], open: openInBrowser, reaches, patience: 150_000 };
export function useFunnelTools(t: Partial<typeof tools>) {
  tools = { ...tools, ...t };
}

/** Tailscale on this computer: installed, signed in and connected (state "Running"), its name in the person's own
 *  network, and whether Funnel is on for FUNNEL_PORT (open to the internet) and the local port it passes requests
 *  on to (0: none). funnel is true only when that port is the share server's own. */
export interface Tailscale {
  installed: boolean;
  state: string;
  name: string;
  funnel: boolean;
  funnelTo: number;
}
/** From Tailscale's serve/funnel config (both status commands print the same one): the local port FUNNEL_PORT's
 *  handler proxies to, when Funnel is allowed there — else 0. (Only that port: the phone's serve on 443 says
 *  "HTTPS" too, and must not pass for Funnel.) */
export function funnelTarget(config: string | null, name: string): number {
  try {
    const j = JSON.parse(config || "{}");
    const at = `${name}:${FUNNEL_PORT}`;
    if (!name || j?.AllowFunnel?.[at] !== true) return 0;
    const proxy = String(j?.Web?.[at]?.Handlers?.["/"]?.Proxy || "");
    return Number(proxy.match(/^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/?$/)?.[1] || 0);
  } catch {
    return 0;
  }
}
export function tailscaleStatus(): Promise<Tailscale> {
  const [bin, ...pre] = tools.tailscale;
  const run = (args: string[]) =>
    new Promise<string | null>((done) =>
      execFile(bin, [...pre, ...args], { windowsHide: true, timeout: 8000 }, (e, out) =>
        done(out ? String(out) : e ? null : ""),
      ),
    );
  return Promise.all([run(["status", "--json"]), run(["funnel", "status", "--json"])]).then(([status, funnel]) => {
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
    const funnelTo = funnelTarget(funnel, name);
    return { installed, state, name, funnelTo, funnel: funnelTo > 0 && funnelTo === ports.share };
  });
}
export async function until(test: (t: Tailscale) => boolean, ms: number): Promise<Tailscale> {
  const began = Date.now();
  for (;;) {
    const t = await tailscaleStatus();
    if (test(t) || Date.now() - began > ms) return t;
    await pause(2000);
  }
}
/** What answers at a port of this computer is a share server (another copy of Archmarshal's). */
export async function sharesAt(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) });
    return r.headers.get(SHARE_MARK) === "1";
  } catch {
    return false;
  }
}
/** Ends Funnel on its own port. (Only that one: `funnel reset` would end the phone's serve on 443 too.) */
export function funnelOff(): Promise<void> {
  const [bin, ...pre] = tools.tailscale;
  return new Promise<void>((done) =>
    execFile(bin, [...pre, "funnel", `--https=${FUNNEL_PORT}`, "off"], { windowsHide: true, timeout: 15_000 }, () =>
      done(),
    ),
  );
}
