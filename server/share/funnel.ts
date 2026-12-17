// Tailscale Funnel for sharing (the person's side of server/share/, like main.ts and its API): the share server
// answers only this computer, so shares reach other people over the internet through Tailscale's Funnel — the same
// way Archmarshal answers from the person's phone (server/remote.ts), with its same steps and its same way of
// opening the pages Tailscale asks the person to visit. From the one button in Settings → Sharing it: starts the
// share server if it isn't running, has Tailscale installed and signed in (the first "enable Funnel" page opens on
// its own, and it waits for it), switches Funnel on for the share server's port (at FUNNEL_PORT, 8443: the phone's
// serve keeps 443, tailnet only), then a look that the address really answers with the share server — and the address it is published at is what invite links and the Origin allow-list use after
// that (mail.ts's setPublicBase). What it's at is in funnelState(), for the settings to render like the phone's:
// not set up (setup null), a step under way (with the page it opened, if one did), done with the address, or
// failed with what went wrong — Tailscale missing or not answering are answers, not crashes.
//
// Off the internet again (Settings → Sharing): pauseSharing() ends Funnel and stops the share server until it's resumed
// (startFunnelSetup again), everything shared staying as it is; stopSharing() does the same and takes every share,
// link and sign-in away. Funnel is ended too when Archmarshal quits (closeFunnel) and comes back with it
// (restoreFunnel): Tailscale would otherwise go on passing the public address to that port, whatever program has it next.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { openInBrowser } from "../desktop";
import { ports, removeAllShares, setPublicBase, SHARE_MARK, startShareServer, stopShareServer } from "./server";
import { setSharingState, sharingState } from "./state";

/** The public port Funnel opens for the share server. (443 is the phone's, tailnet only, server/remote.ts: Funnel
 *  must never be switched on there, nor that serve touched.) */
export const FUNNEL_PORT = 8443;
const BIN = process.platform === "win32" ? "C:\\Program Files\\Tailscale\\tailscale.exe" : "tailscale";
type Step = "check" | "install" | "signin" | "enable" | "verify" | "done" | "failed";
export interface FunnelSetup {
  step: Step;
  link?: string;
  error?: string;
  at: number;
}
let setup: FunnelSetup | null = null;
let address = ""; // the verified public address, once it answers (shown only when the setup is done)
const LONG = 15 * 60_000;
// (Tailscale's own link for switching HTTPS on can land on its sign-in page instead. Its DNS page has the switch.)
export const HTTPS_PAGE = "https://login.tailscale.com/admin/dns";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
let tools = { tailscale: [BIN], winget: ["winget"], open: openInBrowser, reaches, patience: 150_000 };
export function useFunnelTools(t: Partial<typeof tools>) {
  tools = { ...tools, ...t };
}

/** Tailscale on this computer: installed, signed in and connected (state "Running"), its name in the person's own
 *  network, and whether Funnel is on for FUNNEL_PORT (open to the internet) and the local port it passes requests
 *  on to (0: none). funnel is true only when that port is the share server's own. */
interface Tailscale {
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

/** Runs a command, opening any Tailscale page it asks the person to visit; done when it ends well. (The phone's
 *  own, server/remote.ts's watch: the same pages, opened the same way.) */
let running: ChildProcess | null = null;
function watch([cmd, ...pre]: string[], args: string[], ms = LONG): Promise<void> {
  return new Promise((done, fail) => {
    let out = "";
    const child = spawn(cmd, [...pre, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    running = child;
    const end = setTimeout(() => child.kill(), ms);
    const read = (b: Buffer) => {
      out = (out + b.toString()).slice(-4000);
      const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/g)?.pop();
      // (Tailscale's own link for HTTPS (/f/serve) can land on its sign-in page: its DNS page has that switch. The
      // link for Funnel (/f/funnel) is the page that allows Funnel itself, and is opened as it is.)
      const show = link && /login\.tailscale\.com\/f\/serve/.test(link) ? HTTPS_PAGE : link;
      if (show && setup && show !== setup.link) {
        setup.link = show;
        void Promise.resolve(tools.open(show)).catch((e) =>
          console.error("The browser couldn't be opened:", e.message),
        );
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", (e) => {
      clearTimeout(end);
      fail(e);
    });
    child.on("close", (code) => {
      clearTimeout(end);
      code === 0
        ? done()
        : fail(new Error(out.trim().split("\n").slice(-3).join(" ").slice(0, 400) || `${cmd} stopped (${code})`));
    });
  });
}
async function until(test: (t: Tailscale) => boolean, ms: number): Promise<Tailscale> {
  const began = Date.now();
  for (;;) {
    const t = await tailscaleStatus();
    if (test(t) || Date.now() - began > ms) return t;
    await pause(2000);
  }
}

/** Which setup is the current one: pausing or stopping meanwhile makes the one under way end at its next step. */
let turn = 0;
class Ended extends Error {}
async function runFunnel() {
  const mine = ++turn,
    still = () => {
      if (mine !== turn) throw new Ended("ended");
    };
  const go = (step: Step) => {
    still();
    setup = { step, at: Date.now() };
  };
  try {
    // (The share server first: Funnel points at the port it actually listens on, and the link's address comes from
    // it as soon as it runs — this computer's, until the public one answers.)
    if (!ports.share) await startShareServer();
    const port = ports.share;
    let t = await tailscaleStatus();
    if (!t.installed) {
      if (process.platform !== "win32")
        throw new Error("Install Tailscale from tailscale.com/download, then press Set up again.");
      go("install");
      await watch(tools.winget, [
        "install",
        "--id",
        "Tailscale.Tailscale",
        "-e",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
      ]).catch((e: Error) => {
        throw new Error(
          (e as NodeJS.ErrnoException).code === "ENOENT"
            ? "Windows can't install it by itself here. Install Tailscale from tailscale.com/download, then press Set up again."
            : `Tailscale wasn't installed (was Windows' prompt allowed?). ${e.message}`,
        );
      });
      t = await until((x) => x.state !== "", 90_000);
    }
    const signIn = async (again: boolean) => {
      go("signin");
      // (Never signed in: login; signed in but switched off: up, which keeps the person's own settings; dropped by
      // Tailscale's servers: down and up, which asks to sign in again.)
      if (again) await watch(tools.tailscale, ["down"], 30_000);
      await watch(tools.tailscale, [!again && t.state !== "Stopped" ? "login" : "up"]);
      t = await until((x) => !!x.name, 60_000);
      if (!t.name)
        throw new Error(
          "Tailscale isn't connected yet. Open Tailscale, check you're signed in, then press Set up again.",
        );
    };
    const enable = async () => {
      if (t.funnel) return;
      go("enable");
      for (const began = Date.now(); ; await pause(5000)) {
        still();
        try {
          await watch(tools.tailscale, ["funnel", "--bg", `--https=${FUNNEL_PORT}`, `http://127.0.0.1:${port}`]);
          break;
        } catch (e) {
          still();
          if (!setup?.link || Date.now() - began > LONG) throw e;
        } // (Waiting for the page to switch Funnel on.)
      }
    };
    // (The first time, Tailscale fetches the address's certificate: up to a minute or two.)
    const origin = () => `https://${t.name}:${FUNNEL_PORT}`;
    const answers = async () => {
      go("verify");
      for (
        const began = Date.now();
        Date.now() - began < tools.patience;
        await pause(Math.min(5000, tools.patience / 3))
      )
        if (await tools.reaches(origin())) return true;
      return false;
    };
    if (t.state !== "Running") await signIn(false);
    await enable();
    if (!(await answers())) {
      still();
      await signIn(true);
      t = await tailscaleStatus();
      await enable();
      if (!(await answers()))
        throw new Error(
          `Tailscale is set up, but ${origin()} doesn't answer. Open Tailscale, sign out and in again, then press Set up again.`,
        );
    }
    still();
    setSharingState({ on: true });
    address = origin();
    setPublicBase(address); // invite links and the share server's Origin allow-list use it from here on
    go("done");
  } catch (e) {
    // (Ended by a pause: whatever it had switched on by then goes off again, and the pause's own state stands.)
    if (mine !== turn) {
      if (!setup) await funnelOff();
      return;
    }
    setup = { step: "failed", error: (e as Error).message, at: Date.now() };
  }
}

/** The button, and Resume: starts the setup (already under way: its state as it is, and nothing is started twice). */
export function startFunnelSetup(): FunnelSetup | null {
  const busy = setup && setup.step !== "done" && setup.step !== "failed";
  if (!busy) {
    if (sharingState().paused) setSharingState({ paused: false });
    clearTimeout(again);
    closing = false;
    setup = { step: "check", at: Date.now() };
    void runFunnel();
  }
  return setup;
}

/** What the settings render: the setup's state (null until it's been pressed), the verified address (only once
 *  it's done), and the share server's port (0 when it isn't running). */
export interface FunnelState {
  setup: FunnelSetup | null;
  address: string;
  port: number;
  running: boolean;
  on: boolean;
  paused: boolean;
  closing: boolean;
}
export function funnelState(): FunnelState {
  const { on, paused } = sharingState();
  // (closing: the share server is stopped, but Tailscale hasn't confirmed yet that the public address is gone.)
  return {
    on,
    paused,
    closing,
    setup,
    address: setup?.step === "done" ? address : "",
    port: ports.share,
    running: ports.share > 0,
  };
}

/** What answers at a port of this computer is a share server (another copy of Archmarshal's). */
async function sharesAt(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) });
    return r.headers.get(SHARE_MARK) === "1";
  } catch {
    return false;
  }
}

/** After Archmarshal starts again: when sharing was on, the share server and its public address back, for guests, without
 *  pressing Set up again (and without opening any page). Paused or never set up: nothing is started, and a Funnel still
 *  pointing at this one's port is ended. Tailscale often starts later than Archmarshal: tried again for a while. */
export async function restoreFunnel(tries = 20): Promise<void> {
  const was = sharingState(),
    mine = turn;
  try {
    const t = await tailscaleStatus();
    if (mine !== turn) return; // (Set up, paused or stopped meanwhile.)
    if (!was.on || was.paused) {
      if (was.port && t.funnelTo === was.port && !(await sharesAt(was.port))) void takeDown();
      return;
    }
    if (!t.name) {
      if (t.installed && tries > 0) setTimeout(() => void restoreFunnel(tries - 1), 30_000).unref();
      return;
    }
    // (Another Archmarshal on this computer has the public address: it isn't taken over, only by Set up.)
    if (
      t.funnelTo &&
      t.funnelTo !== ports.share &&
      (ports.share || t.funnelTo !== was.port) &&
      (await sharesAt(t.funnelTo))
    )
      return;
    const port = await startShareServer();
    if (t.funnelTo !== port) {
      const [bin, ...pre] = tools.tailscale;
      await new Promise<void>((done) =>
        execFile(
          bin,
          [...pre, "funnel", "--bg", `--https=${FUNNEL_PORT}`, `http://127.0.0.1:${port}`],
          { windowsHide: true, timeout: 30_000 },
          () => done(),
        ),
      );
      const now = await tailscaleStatus();
      if (mine !== turn) {
        if (sharingState().paused) await funnelOff();
        return;
      }
      if (now.funnelTo !== port)
        throw new Error("Tailscale didn't open the public address again. Press Set up sharing.");
    }
    address = `https://${t.name}:${FUNNEL_PORT}`;
    setPublicBase(address);
    setup = { step: "done", at: Date.now() };
  } catch (e) {
    console.error("[share] Funnel wasn't restored:", (e as Error).message);
    if (mine === turn) setup = { step: "failed", error: (e as Error).message, at: Date.now() };
  }
}

/** Ends Funnel on its own port. (Only that one: `funnel reset` would end the phone's serve on 443 too.) */
function funnelOff(): Promise<void> {
  const [bin, ...pre] = tools.tailscale;
  return new Promise<void>((done) =>
    execFile(bin, [...pre, "funnel", `--https=${FUNNEL_PORT}`, "off"], { windowsHide: true, timeout: 15_000 }, () =>
      done(),
    ),
  );
}
let closing = false;
let again: NodeJS.Timeout | undefined;
/** Ends Funnel and looks that it's gone, trying again every minute until Tailscale says so. (Guests are out at once
 *  either way: the share server is stopped by then.) */
async function takeDown(): Promise<void> {
  clearTimeout(again);
  const mine = turn;
  closing = true;
  await funnelOff();
  const t = await tailscaleStatus();
  if (mine !== turn) return;
  closing = t.funnelTo > 0 || (t.installed && !t.name);
  if (closing) {
    again = setTimeout(() => void takeDown(), 60_000);
    again.unref();
  }
}

/** Takes the share server back off the internet: Funnel ended (best effort), the public address forgotten (invite
 *  links fall back to this computer's), the state back to not set up. The share server itself keeps answering this
 *  computer. */
export async function teardownFunnel(): Promise<void> {
  turn++;
  running?.kill();
  setPublicBase("");
  address = "";
  setup = null;
  await takeDown();
}

/** Pause: nobody outside reaches anything, from this moment until it's resumed, over restarts too. Guests' connections
 *  are cut, an upload under way is dropped. Shares, invite links and sign-ins stay, and work again once resumed. */
export async function pauseSharing(): Promise<void> {
  setSharingState({ paused: true }); // (First: from here on nothing starts the share server again.)
  await stopShareServer();
  await teardownFunnel();
}

/** Stop sharing: off the internet, and every share, override, unused link and sign-in gone. Sharing something later
 *  starts from nothing: Set up, and new invites. */
export async function stopSharing(): Promise<void> {
  setSharingState({ paused: true });
  await stopShareServer();
  removeAllShares();
  await teardownFunnel();
  setSharingState({ on: false, paused: false });
}

/** Archmarshal quits: Funnel doesn't stay on without it. */
export async function closeFunnel(): Promise<void> {
  if (address) await funnelOff();
}
