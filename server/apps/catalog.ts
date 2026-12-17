// The apps the portal knows where to get: each with its GitHub repository and how it's built and started. Installing
// one downloads it (git clone) into data/apps, builds it, adds it to the list with its start command (so the portal
// starts it from then on), and starts it. Updating one that was installed this way pulls the newest version, builds
// it and restarts it. It runs in the background, so the page polls GET /api/apps/catalog.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA, readSettings, writeSettings } from "../store";
import { startApp } from "./launch";
import { liveApps, restartApp } from "./registry";

interface CatalogApp {
  /** The id its manifest gives (how one that's in the list already is recognised). */
  id: string;
  name: string;
  description: string;
  icon: string;
  /** Its GitHub page; cloned from there. */
  repo: string;
  /** Where it answers once started. */
  url: string;
  /** Run in its folder after downloading, in order. */
  build: string[];
  /** Starts it (in its folder). */
  start: string;
}

const CATALOG: CatalogApp[] = [
  {
    id: "trip",
    name: "Trip planner",
    icon: "map",
    description: "Plans trips day by day on a map: routes, stays, costs and bookings.",
    repo: "https://github.com/notetuwu/trip-planner",
    url: "http://127.0.0.1:5173",
    build: ["npm install", "npm run build"],
    start: "node dist/server/main.js",
  },
];

const dirOf = (a: CatalogApp) => path.join(DATA, "apps", a.repo.split("/").pop()!);
const installed = (a: CatalogApp) => fs.existsSync(path.join(dirOf(a), ".git"));

interface Job {
  action: "install" | "update";
  step: string;
  log: string[];
  done: boolean;
  error?: string;
}
const jobs = new Map<string, Job>();

/** Runs one command in a folder, hidden, keeping the last lines it prints; fails with them when it does. */
function run(j: Job, command: string, cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { cwd, shell: true, windowsHide: true });
    const keep = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) if (line.trim()) j.log.push(line.trim().slice(0, 300));
      j.log.splice(0, Math.max(0, j.log.length - 30));
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (e) => reject(new Error(`Couldn't run "${command}": ${e.message}`)));
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`"${command}" failed:\n${j.log.slice(-6).join("\n")}`)),
    );
  });
}

async function work(a: CatalogApp, j: Job) {
  const dir = dirOf(a);
  if (j.action === "update") {
    j.step = "Getting the newest version…";
    await run(j, "git pull --ff-only", dir);
  } else if (!installed(a)) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    j.step = `Downloading ${a.name} from GitHub…`;
    await run(j, `git clone --depth 1 ${a.repo} "${dir}"`, path.dirname(dir)).catch((e) => {
      throw new Error(
        /not recognized|not found|ENOENT/i.test((e as Error).message)
          ? "Git is needed to download it and wasn't found: install Git (git-scm.com), then try again."
          : (e as Error).message,
      );
    });
  }
  for (const command of a.build) {
    j.step = `Building it (${command})…`;
    await run(j, command, dir);
  }
  // Into the list, with how it's started, unless it's there already (then it keeps what was chosen for it).
  const apps = readSettings().apps;
  if (!apps.some((e) => e.url === a.url))
    writeSettings({
      apps: [
        ...apps,
        {
          url: a.url,
          enabled: true,
          grants: { models: false, gmail: false, drive: false, cloud: false },
          start: { cwd: dir, command: a.start, auto: true },
        },
      ],
    });
  const entry = readSettings().apps.find((e) => e.url === a.url)!;
  j.step = `Starting ${a.name}…`;
  if (j.action === "update" && (await liveApps()).some((x) => x.url === a.url && x.running && x.restart))
    await restartApp(a.url, a.name);
  else if (entry.start) await startApp(entry);
}

function begin(a: CatalogApp, action: Job["action"]) {
  const now = jobs.get(a.id);
  if (now && !now.done) return;
  const j: Job = { action, step: "Starting…", log: [], done: false };
  jobs.set(a.id, j);
  work(a, j)
    .then(() => {
      j.step =
        action === "update"
          ? `${a.name} is up to date and running.`
          : `${a.name} is installed and running. Decide what it may use under “Apps the chat can use”.`;
    })
    .catch((e) => {
      j.error = (e as Error).message;
    })
    .finally(() => {
      j.done = true;
    });
}

/** The catalog as the page shows it: what's in the list already, what was installed from here, what's under way. */
async function view() {
  const live = await liveApps(),
    entries = readSettings().apps;
  return CATALOG.map((a) => {
    const j = jobs.get(a.id);
    return {
      id: a.id,
      name: a.name,
      description: a.description,
      icon: a.icon,
      repo: a.repo,
      url: a.url,
      dir: dirOf(a),
      installed: installed(a),
      added: entries.some((e) => e.url === a.url) || live.some((x) => x.id === a.id && !x.builtIn),
      job: j ? { action: j.action, step: j.step, log: j.log.slice(-4), done: j.done, error: j.error } : null,
    };
  });
}

/** For a chat's own tools (server/own/apps.ts): the catalog as Settings shows it, one entry whole (its commands, to
 *  name them when the person is asked), and an install begun as the Install button begins it. */
export const catalogView = view;
export const catalogEntry = (id: string) => CATALOG.find((a) => a.id === id) || null;
export const catalogInstall = (id: string) => {
  const a = CATALOG.find((x) => x.id === id);
  if (a) begin(a, "install");
};

type Send = (status: number, body: unknown) => void;
/** GET /api/apps/catalog, and POST /api/apps/catalog/install or /update with { id }. */
export async function handleCatalog(method: string, p: string, body: any, send: Send) {
  if (method === "POST") {
    const a = CATALOG.find((x) => x.id === String(body?.id || "")),
      action = p.endsWith("/update") ? "update" : "install";
    if (!a) return send(400, { error: "No such app." });
    if (action === "update" && !installed(a))
      return send(400, { error: `${a.name} wasn't installed from here, so it isn't updated from here.` });
    begin(a, action);
  }
  send(200, await view());
}
