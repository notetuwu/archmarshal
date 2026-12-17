// SearXNG on this computer, managed from Settings → Web search: a private search engine in Docker that the apps
// search the web through (a model on this computer can't search by itself). Setting it up installs Docker Desktop if
// it's missing (Windows), starts Docker, downloads SearXNG and runs it where only this computer reaches it; it's
// started again with the portal, and whenever an app finds it not answering; and it can be taken away again. All of
// it runs in the background, so the page polls GET /api/searxng. This is the trip planner's SearXNG set-up (its
// server/routes/searxng.ts) moved here: an app opened inside the portal uses this one instead of setting up its own.
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DATA } from "./store";

const NAME = "archmarshal-searxng";
const IMAGE = "searxng/searxng:latest";
/** Its settings (mounted into the container), and which port it was given when it was set up. */
const DIR = path.join(DATA, "searxng"),
  STATE = path.join(DATA, "searxng.json");
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let kept: number | null = null;
const port = () =>
  (kept ??= (() => {
    try {
      const p = Number(JSON.parse(fs.readFileSync(STATE, "utf8")).port);
      return p > 1023 && p < 65536 ? p : 0;
    } catch {
      return 0;
    }
  })());
/** Where it answers once set up ("" before that). */
export const searxngUrl = () => (port() ? `http://127.0.0.1:${port()}` : "");
const installed = () => !!port() && fs.existsSync(DIR);
/** Set up here (whether or not it's running right now: `ensureSearxng` starts it). */
export const searxngInstalled = installed;

/** The first port from `from` on that nothing on this computer listens on (other projects use ports too). */
async function freePort(from: number): Promise<number> {
  for (let p = from; p < from + 200; p++) {
    const free = await new Promise<boolean>((resolve) => {
      const s = net.createServer();
      s.once("error", () => resolve(false));
      s.listen(p, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    if (free) return p;
  }
  throw new Error(`No free port from ${from} on.`);
}

/** Where a set-up or start is: the page shows these as steps (Docker installed, Docker running, SearXNG downloaded,
 *  running, answering). */
type Stage = "docker-install" | "docker-start" | "pull" | "run" | "wait" | "remove";
interface Job {
  action: "install" | "start" | "uninstall";
  step: string;
  stage?: Stage;
  done: boolean;
  error?: string;
}
let job: Job | null = null;

const DESKTOP_DIR = path.join(process.env.ProgramFiles || "C:\\Program Files", "Docker", "Docker");
/** Docker's command: its full path on Windows, so it's found right after installing (before PATH is refreshed). */
const dockerBin = () => {
  const full = path.join(DESKTOP_DIR, "resources", "bin", "docker.exe");
  return process.platform === "win32" && fs.existsSync(full) ? full : "docker";
};
const docker = (args: string[], ms = 20000) =>
  new Promise<string>((resolve, reject) =>
    execFile(dockerBin(), args, { timeout: ms, windowsHide: true, maxBuffer: 4 << 20 }, (err, out, errOut) =>
      err
        ? reject(new Error((errOut || err.message).trim().split("\n").pop() || "docker failed"))
        : resolve(out.trim()),
    ),
  );

/** "missing": no Docker; "stopped": Docker is installed but its engine isn't running; "ok". */
async function dockerState(): Promise<"missing" | "stopped" | "ok"> {
  try {
    await docker(["version", "--format", "{{.Server.Version}}"], 8000);
    return "ok";
  } catch (e) {
    return /not recognized|ENOENT|not found/i.test(errMsg(e)) ? "missing" : "stopped";
  }
}

/** Starts Docker Desktop on Windows and waits up to two minutes for its engine. */
async function startDocker() {
  const exe = path.join(DESKTOP_DIR, "Docker Desktop.exe");
  if (process.platform !== "win32" || !fs.existsSync(exe))
    throw new Error("Docker isn't running: start Docker, then try again");
  // -Autostart is what Windows' own start-at-login uses: Docker comes up in the tray without opening its dashboard.
  spawn(exe, ["-Autostart"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(2000);
    if ((await dockerState()) === "ok") return;
  }
  throw new Error("Docker Desktop didn't start in time: open it, wait until it says it's running, then try again");
}

/** Installs Docker Desktop with winget (Windows asks for permission). It may need WSL and a restart before it runs. */
async function installDocker(j: Job) {
  if (process.platform !== "win32")
    throw new Error("Docker isn't installed: install Docker (docker.com), then try again");
  j.stage = "docker-install";
  j.step = "Installing Docker Desktop (Windows will ask for permission; this takes a few minutes)…";
  await new Promise<void>((resolve, reject) =>
    execFile(
      "winget",
      [
        "install",
        "-e",
        "--id",
        "Docker.DockerDesktop",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
      ],
      { timeout: 30 * 60 * 1000, windowsHide: true, maxBuffer: 8 << 20 },
      (err, out) =>
        err && !fs.existsSync(path.join(DESKTOP_DIR, "Docker Desktop.exe"))
          ? reject(
              new Error(
                /not recognized|ENOENT/i.test(err.message)
                  ? "Couldn't install Docker: winget is missing. Get Docker Desktop from docker.com, then try again"
                  : `Couldn't install Docker Desktop: ${String(out || err.message)
                      .trim()
                      .split("\n")
                      .pop()}`,
              ),
            )
          : resolve(),
    ),
  );
  j.stage = "docker-start";
  j.step = "Starting Docker for the first time…";
  try {
    await startDocker();
  } catch {
    throw new Error(
      "Docker Desktop is installed. Restart the computer, open Docker Desktop once and accept its terms, then press Set up again",
    );
  }
}

const containerState = async () => {
  try {
    return await docker(["inspect", "-f", "{{.State.Status}}", NAME], 8000);
  } catch {
    return "";
  }
};
/** The folder the container reads its settings from, as Docker has it ("" when there's none). */
const mountOf = async () => {
  try {
    return await docker(
      ["inspect", "-f", '{{range .Mounts}}{{if eq .Destination "/etc/searxng"}}{{.Source}}{{end}}{{end}}', NAME],
      8000,
    );
  } catch {
    return "";
  }
};
/** The container reads its settings from a folder that is gone: it was made before Archmarshal's folder was moved or
 *  renamed (Docker then keeps the old folder alive, and the settings written here never reach it). A folder that is
 *  still there is another copy of Archmarshal's on this computer (the one worked on beside the one in use, each with
 *  its own data): they share the one container as it is. (Seen on 2026-12-13: each copy, when started, took the
 *  container away from the other and downloaded SearXNG again.) */
const moved = async () => {
  const at = await mountOf();
  return (
    !!at &&
    path.resolve(at).toLowerCase() !== path.resolve(DIR).toLowerCase() &&
    !fs.existsSync(path.join(at, "settings.yml"))
  );
};
/** SearXNG's image is on this computer already (then it isn't downloaded again). */
const haveImage = async () => {
  try {
    return !!(await docker(["image", "inspect", "-f", "{{.Id}}", IMAGE], 8000)).trim();
  } catch {
    return false;
  }
};

/** Answers a JSON search? (Fresh SearXNG takes a few seconds to start.) */
async function answers() {
  if (!port()) return false;
  try {
    const r = await fetch(`${searxngUrl()}/search?q=test&format=json`, { signal: AbortSignal.timeout(8000) });
    return r.ok;
  } catch {
    return false;
  }
}

function writeConfig() {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, "settings.yml");
  if (fs.existsSync(file)) return;
  // The defaults, plus the JSON format apps search with; no rate limiter (only this computer can reach it).
  fs.writeFileSync(
    file,
    [
      "use_default_settings: true",
      "server:",
      `  secret_key: "${crypto.randomBytes(24).toString("hex")}"`,
      "  limiter: false",
      "  image_proxy: false",
      "search:",
      "  formats:",
      "    - html",
      "    - json",
      "",
    ].join("\n"),
  );
}

/** Sets SearXNG up, or (start) only starts Docker and SearXNG again: a start never installs Docker by itself. */
async function install(j: Job) {
  const state = await dockerState();
  if (state === "missing" && j.action === "start")
    throw new Error("Docker isn't installed: press Set up to install it");
  if (state === "missing") await installDocker(j);
  if (state === "stopped") {
    j.stage = "docker-start";
    j.step = "Starting Docker…";
    await startDocker();
  }
  writeConfig();
  const there = await containerState(),
    elsewhere = !!there && (await moved());
  if (!there || !port() || elsewhere) {
    // (A container left from a set-up whose port isn't known any more, or that reads another folder, is made anew.)
    if (there) await docker(["rm", "-f", NAME]).catch(() => {});
    if (!(await haveImage())) {
      j.stage = "pull";
      j.step = "Downloading SearXNG (about 200 MB)…";
      await docker(["pull", IMAGE], 15 * 60 * 1000);
    }
    j.stage = "run";
    j.step = "Starting SearXNG…";
    // (Made anew because the folder moved: on the port it had, which apps may have been told.)
    const p = elsewhere && port() ? port()! : await freePort(47716);
    // Only this computer can reach it; it starts again with Docker.
    await docker(
      [
        "run",
        "-d",
        "--name",
        NAME,
        "--restart",
        "unless-stopped",
        "-p",
        `127.0.0.1:${p}:8080`,
        "-v",
        `${DIR}:/etc/searxng`,
        IMAGE,
      ],
      60000,
    );
    fs.writeFileSync(STATE, JSON.stringify({ port: p }));
    kept = p;
  } else {
    j.stage = "run";
    j.step = "Starting SearXNG…";
    await docker(["start", NAME]);
  }
  j.stage = "wait";
  j.step = "Waiting for SearXNG to answer…";
  for (let i = 0; i < 45 && !(await answers()); i++) await sleep(2000);
  if (!(await answers())) throw new Error("SearXNG started but doesn't answer searches yet: try again in a minute");
}

async function uninstall(j: Job) {
  if ((await dockerState()) === "ok") {
    j.stage = "remove";
    j.step = "Removing SearXNG…";
    await docker(["rm", "-f", NAME]).catch(() => {});
    await docker(["rmi", IMAGE], 60000).catch(() => {}); // kept if something else uses it (an app's own SearXNG)
  } else if (installed()) throw new Error("Docker isn't running: start it so SearXNG can be removed, then try again");
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.rmSync(STATE, { force: true });
  kept = null;
}

function run(action: Job["action"]) {
  if (job && !job.done) return;
  const j: Job = (job = { action, step: "Checking Docker…", done: false });
  (action === "uninstall" ? uninstall(j) : install(j))
    .then(() => {
      j.step =
        action === "install" ? "SearXNG is set up" : action === "start" ? "SearXNG is running" : "SearXNG is removed";
    })
    .catch((e) => {
      j.error = errMsg(e);
    })
    .finally(() => {
      j.done = true;
    });
}

let ensuring: Promise<boolean> | null = null,
  lastStart = 0;
/** Makes sure the SearXNG set up here answers: starts Docker and it if they aren't running (a start is tried at most
 *  once every 5 minutes; one under way is waited for). False when it isn't set up, or can't be started. */
export function ensureSearxng(): Promise<boolean> {
  if (!installed()) return Promise.resolve(false);
  return (ensuring ||= (async () => {
    try {
      if (await answers()) return true;
      if (!job || job.done) {
        if (Date.now() - lastStart < 5 * 60 * 1000 || (await dockerState()) === "missing") return false;
        lastStart = Date.now();
        // As a job, so Settings shows its steps while it starts.
        run("start");
      }
      while (job && !job.done) await sleep(1000);
      return !job?.error && (await answers());
    } catch {
      return false;
    } finally {
      ensuring = null;
    }
  })());
}

/** With the portal: have Docker and SearXNG running by the time an app searches. */
export function startSearxngIfSetUp() {
  if (!installed()) return;
  // (A container that still reads the folder from before a move is made anew on the way.)
  (async () => {
    if ((await dockerState()) === "ok" && (await moved())) {
      run("start");
      while (job && !job.done) await sleep(1000);
    } else await ensureSearxng();
  })().catch(() => {});
}

/** What apps are told (GET /api/share/ai): the address to search at, when SearXNG is set up here. */
export const sharedSearxng = () => (installed() ? { url: searxngUrl() } : null);

/** Everything the page shows about it. */
async function info() {
  const [dockerNow, container] = await Promise.all([dockerState(), containerState()]);
  const running = container === "running";
  return {
    installed: installed(),
    running,
    answering: running && (await answers()),
    container,
    docker: dockerNow,
    url: searxngUrl(),
    busy: !!job && !job.done,
    platform: process.platform,
    job,
  };
}

/** For a chat's own tools (server/own/websearch.ts): Docker as this file runs it, the container's name and the folder
 *  this copy's settings are in, what's under way, whether it answers, and a set-up or start begun as Settings begins
 *  it. */
export const searxngParts = {
  docker,
  name: NAME,
  dir: DIR,
  job: () => job,
  answers,
  begin: (action: "install" | "start") => run(action),
};

type Send = (status: number, body: unknown) => void;
/** /api/searxng (how it stands), and POST /api/searxng/install, /start, /uninstall. */
export async function handleSearxng(method: string, p: string, send: Send) {
  const action = method === "POST" ? p.slice("/api/searxng/".length) : "";
  if (action === "install" || action === "start" || action === "uninstall") run(action);
  else if (p !== "/api/searxng") return send(404, { error: "Not found" });
  send(200, await info());
}
