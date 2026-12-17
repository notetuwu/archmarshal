// Archmarshal from the person's phone (Settings → Phone). The server answers only this computer (main.ts, refused): a
// request for another address (Tailscale's, which passes the phone's requests on to this computer) is let in only
// from a device that was paired, and only while phone access is on. Pairing: Settings shows a code (a QR code and a
// link, for ten minutes, once); the phone that opens it is given a key of its own as a cookie, which Settings lists
// and can take back. Never the terminals (their WebSockets stay this computer's), never the MCP line of code chats.
//
//   GET    /api/remote                 → { on, devices, setup, tailscale } (this computer only)
//   PUT    /api/remote                 { on }                               (this computer only)
//   POST   /api/remote/pair            → { token, until }                  (this computer only)
//   DELETE /api/remote/devices/:id                                         (this computer only)
//   POST   /api/remote/setup           { port } → installs, signs in, serves (this computer only)
//   POST   /api/remote/claim           { token, name }                     (the phone: sets its cookie)
//   GET    /api/remote/me              → { paired } for the phone's page
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { openInBrowser } from "./desktop";
import { DATA } from "./store";

const FILE = path.join(DATA, "remote.json"),
  COOKIE = "am_device",
  PAIR_MS = 10 * 60_000;
interface Device {
  id: string;
  name: string;
  key: string;
  added: number;
  seen: number;
}
interface State {
  on: boolean;
  devices: Device[];
}
let pairing: { key: string; until: number } | null = null;
const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
function read(): State {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return {
      on: s.on === true,
      devices: Array.isArray(s.devices) ? s.devices.filter((d: Device) => d && typeof d.key === "string") : [],
    };
  } catch {
    return { on: false, devices: [] };
  }
}
function write(s: State) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
}

const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** Headers a proxy puts on what it passes on (Tailscale sets X-Forwarded-For itself, on every request). */
const PASSED_ON = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "tailscale-user-login"];
/** The request is for this computer's own address (what the page opened here uses), and was made here. The Host alone
 *  doesn't say so: it's whatever the visitor wrote, and Tailscale passes it on as it is. (Until 2026-12-15 any device of
 *  the tailnet could write "Host: localhost" and was taken for this computer, unpaired, terminals included.) */
export const isLocalHost = (req: IncomingMessage) =>
  localHost.test(req.headers.host || "") && !PASSED_ON.some((h) => req.headers[h] !== undefined);
function cookieOf(req: IncomingMessage): string {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return "";
      }
    }
  }
  return "";
}
let lastSeenWrite = 0;
/** The paired device a request comes from (with phone access on), else null. Its page's own requests only: one that
 *  names another site as its origin is refused, whatever cookie it carries. */
export function deviceOf(req: IncomingMessage): Device | null {
  const s = read(),
    key = cookieOf(req);
  if (!s.on || !key) return null;
  const origin = req.headers.origin;
  if (origin && origin.replace(/^https?:\/\//, "") !== req.headers.host) return null;
  const d = s.devices.find((x) => crypto.timingSafeEqual(Buffer.from(x.key), Buffer.from(hash(key))));
  if (d && Date.now() - lastSeenWrite > 60_000) {
    lastSeenWrite = Date.now();
    d.seen = Date.now();
    write(s);
  }
  return d || null;
}

const BIN = process.platform === "win32" ? "C:\\Program Files\\Tailscale\\tailscale.exe" : "tailscale";
interface Tailscale {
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
let tools = { tailscale: [BIN], winget: ["winget"], open: openInBrowser, reaches, patience: 150_000 };
export function useTools(t: Partial<typeof tools>) {
  tools = { ...tools, ...t };
}
/** Tailscale on this computer: installed, signed in and connected (state "Running"), its name in the person's own
 *  network, and whether it passes requests on here: to `port`, this copy's page (0: wherever to). Another copy of
 *  Archmarshal on this computer may have set it up for itself, and isn't running now: the phone then gets a white page. */
function tailscale(port = 0): Promise<Tailscale> {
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
    // (Its own entry, on 443: the same config holds the Funnel for sharing Drive folders, on 8443, server/share/funnel.ts.)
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

// Setting Tailscale up from the one button: install it (winget; Windows asks the person to allow it), sign in (the
// sign-in page opens in their browser), have it pass requests on here (the first time, Tailscale asks on a page of its
// own to switch HTTPS on for their network: that page opens too, and serve waits for it), phone access on, and then a
// look that the address really answers. (Tailscale here can say it's connected when its servers have dropped this
// computer: then they give no certificate and the address never answers. Signing in again mends it.) What it's at is
// in GET /api/remote's `setup`.
type Step = "check" | "install" | "signin" | "enable" | "verify" | "done" | "failed";
let setup: { step: Step; link?: string; error?: string; at: number } | null = null;
const LONG = 15 * 60_000;
// (Tailscale's own link for switching HTTPS on can land on its sign-in page instead. Its DNS page has the switch.)
export const HTTPS_PAGE = "https://login.tailscale.com/admin/dns";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Runs a command, opening any Tailscale page it asks the person to visit; done when it ends well. */
function watch([cmd, ...pre]: string[], args: string[], ms = LONG): Promise<void> {
  return new Promise((done, fail) => {
    let out = "";
    const child = spawn(cmd, [...pre, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const end = setTimeout(() => child.kill(), ms);
    const read = (b: Buffer) => {
      out = (out + b.toString()).slice(-4000);
      const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/g)?.pop();
      const show = link && /login\.tailscale\.com\/f\//.test(link) ? HTTPS_PAGE : link;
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
async function until(port: number, test: (t: Tailscale) => boolean, ms: number): Promise<Tailscale> {
  const began = Date.now();
  for (;;) {
    const t = await tailscale(port);
    if (test(t) || Date.now() - began > ms) return t;
    await pause(2000);
  }
}
async function runSetup(port: number) {
  const go = (step: Step) => {
    setup = { step, at: Date.now() };
  };
  try {
    const s = read();
    if (!s.on) {
      s.on = true;
      write(s);
    }
    let t = await tailscale(port);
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
      t = await until(port, (x) => x.state !== "", 90_000);
    }
    const signIn = async (again: boolean) => {
      go("signin");
      // (Never signed in: login; signed in but switched off: up, which keeps the person's own settings; dropped by
      // Tailscale's servers: down and up, which asks to sign in again.)
      if (again) await watch(tools.tailscale, ["down"], 30_000);
      await watch(tools.tailscale, [!again && t.state !== "Stopped" ? "login" : "up"]);
      t = await until(port, (x) => !!x.name, 60_000);
      if (!t.name)
        throw new Error(
          "Tailscale isn't connected yet. Open Tailscale, check you're signed in, then press Set up again.",
        );
    };
    const serve = async () => {
      if (t.serving) return;
      go("enable");
      for (const began = Date.now(); ; await pause(5000)) {
        try {
          await watch(tools.tailscale, ["serve", "--bg", String(port)]);
          break;
        } catch (e) {
          if (!setup?.link || Date.now() - began > LONG) throw e;
        } // (Waiting for HTTPS to be switched on.)
      }
    };
    // (The first time, Tailscale fetches the address's certificate: up to a minute or two.)
    const answers = async () => {
      go("verify");
      for (
        const began = Date.now();
        Date.now() - began < tools.patience;
        await pause(Math.min(5000, tools.patience / 3))
      )
        if (await tools.reaches(t.name)) return true;
      return false;
    };
    if (t.state !== "Running") await signIn(false);
    await serve();
    if (!(await answers())) {
      await signIn(true);
      t = await tailscale(port);
      await serve();
      if (!(await answers()))
        throw new Error(
          `Tailscale is set up, but https://${t.name} doesn't answer. Open Tailscale, sign out and in again, then press Set up again.`,
        );
    }
    go("done");
  } catch (e) {
    setup = { step: "failed", error: (e as Error).message, at: Date.now() };
  }
}

let tries: number[] = [];
/** /api/remote… False: not one of them. `local`: the request comes from this computer's own page. */
export async function handleRemote(
  req: IncomingMessage,
  res: ServerResponse,
  p: string,
  local: boolean,
  body: () => Promise<any>,
): Promise<boolean> {
  if (p !== "/api/remote" && !p.startsWith("/api/remote/")) return false;
  const json = (status: number, b: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(b));
  };
  const method = req.method || "GET";
  if (p === "/api/remote/me") {
    json(200, { paired: local || !!deviceOf(req) });
    return true;
  }
  if (p === "/api/remote/claim" && method === "POST") {
    // (A few wrong codes a minute at most: a code can't be guessed by trying.)
    tries = tries.filter((t) => Date.now() - t < 60_000);
    if (tries.length >= 8) {
      json(429, { error: "Too many tries. Wait a minute." });
      return true;
    }
    const b = await body().catch(() => ({})),
      token = String(b?.token || "");
    const s = read();
    if (!s.on || !pairing || Date.now() > pairing.until || !token || hash(token) !== pairing.key) {
      tries.push(Date.now());
      json(403, { error: "This code isn't valid (any more). Make a new one in Settings → Phone on your computer." });
      return true;
    }
    pairing = null;
    const key = crypto.randomBytes(32).toString("base64url"),
      ua = String(req.headers["user-agent"] || "");
    const name =
      String(b?.name || "")
        .trim()
        .slice(0, 40) ||
      (/iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone" : "Phone");
    s.devices.push({ id: crypto.randomUUID().slice(0, 8), name, key: hash(key), added: Date.now(), seen: Date.now() });
    write(s);
    json(
      200,
      { ok: true },
      { "Set-Cookie": `${COOKIE}=${key}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${400 * 86400}` },
    );
    return true;
  }
  // The rest only on this computer.
  if (!local) {
    json(403, { error: "This is set on the computer itself." });
    return true;
  }
  const s = read();
  if (p === "/api/remote" && method === "GET") {
    json(200, {
      on: s.on,
      devices: s.devices.map(({ key: _k, ...d }) => d),
      pairing: pairing && Date.now() < pairing.until ? { until: pairing.until } : null,
      setup,
      tailscale: await tailscale(Number(/:(\d+)$/.exec(req.headers.host || "")?.[1]) || 0),
    });
    return true;
  }
  if (p === "/api/remote" && method === "PUT") {
    s.on = (await body())?.on === true;
    if (!s.on) pairing = null;
    write(s);
    json(200, { on: s.on });
    return true;
  }
  if (p === "/api/remote/pair" && method === "POST") {
    if (!s.on) {
      json(409, { error: "Switch on phone access first." });
      return true;
    }
    const token = crypto.randomBytes(18).toString("base64url");
    pairing = { key: hash(token), until: Date.now() + PAIR_MS };
    json(200, { token, until: pairing.until });
    return true;
  }
  if (p === "/api/remote/setup" && method === "POST") {
    const port = Number((await body())?.port);
    if (!(port > 0 && port < 65536)) {
      json(400, { error: "Which port?" });
      return true;
    }
    const busy = setup && setup.step !== "done" && setup.step !== "failed";
    if (!busy) {
      setup = { step: "check", at: Date.now() };
      void runSetup(port);
    }
    json(200, { setup });
    return true;
  }
  const m = p.match(/^\/api\/remote\/devices\/([\w-]+)$/);
  if (m && method === "DELETE") {
    s.devices = s.devices.filter((d) => d.id !== m[1]);
    write(s);
    json(200, { ok: true });
    return true;
  }
  json(404, { error: "Not found" });
  return true;
}
