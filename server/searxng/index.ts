// SearXNG on this computer, managed from Settings → Web search: a private search engine in Docker that the apps
// search the web through (a model on this computer can't search by itself). Setting it up installs Docker Desktop if
// it's missing (Windows), starts Docker, downloads SearXNG and runs it where only this computer reaches it; it's
// started again with the portal, and whenever an app finds it not answering; and it can be taken away again. All of
// it runs in the background, so the page polls GET /api/searxng. This is the trip planner's SearXNG set-up (its
// server/routes/searxng.ts) moved here: an app opened inside the portal uses this one instead of setting up its own.
// Parts: state.ts (name, port, job), docker.ts (Docker itself), container.ts (set-up, start, removal).
import { answers, containerState, install, moved, uninstall } from "./container";
import { docker, dockerState } from "./docker";
import { DIR, NAME, errMsg, installed, job, searxngUrl, setJob, sleep, type Job } from "./state";

export { searxngUrl } from "./state";
/** Set up here (whether or not it's running right now: `ensureSearxng` starts it). */
export const searxngInstalled = installed;

function run(action: Job["action"]) {
  if (job && !job.done) return;
  const j: Job = setJob({ action, step: "Checking Docker…", done: false });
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
