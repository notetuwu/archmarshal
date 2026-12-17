// How the web search engine stands, for its tools (websearch.ts): Docker and the container looked at, said in plain
// words, and waiting for a set-up or start under way.
import path from "node:path";
import { searxngInstalled, searxngParts, searxngUrl } from "../searxng";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const NAME = searxngParts.name;

/** Docker as the web search runs it, and the rest of searxng.ts this needs; tests put their own in. */
export const engine = {
  docker: (args: string[], ms?: number) => searxngParts.docker(args, ms),
  begin: (action: "install" | "start") => searxngParts.begin(action),
  job: () => searxngParts.job(),
  answers: () => searxngParts.answers(),
  installed: () => searxngInstalled(),
  url: () => searxngUrl(),
  dir: () => searxngParts.dir,
};

interface Look {
  docker: "missing" | "stopped" | "ok";
  /** The container's state as Docker says it ("running", "exited"…), "" when there's none. */
  container: string;
  /** The folder it reads its settings from. */
  mount: string;
  /** It's this copy's: it reads this copy's settings folder. */
  mine: boolean;
  /** Set up by this copy (its port is known here). */
  here: boolean;
  answering: boolean;
  busy: string;
}

export async function look(): Promise<Look> {
  let docker: Look["docker"] = "ok";
  try {
    await engine.docker(["version", "--format", "{{.Server.Version}}"], 8000);
  } catch (e) {
    docker = /not recognized|ENOENT|not found/i.test((e as Error).message) ? "missing" : "stopped";
  }
  let container = "",
    mount = "";
  if (docker === "ok") {
    try {
      container = (await engine.docker(["inspect", "-f", "{{.State.Status}}", NAME], 8000)).trim();
    } catch {
      /* none */
    }
    if (container) {
      try {
        mount = (
          await engine.docker(
            ["inspect", "-f", '{{range .Mounts}}{{if eq .Destination "/etc/searxng"}}{{.Source}}{{end}}{{end}}', NAME],
            8000,
          )
        ).trim();
      } catch {
        /* not told */
      }
    }
  }
  const mine = !mount || path.resolve(mount).toLowerCase() === path.resolve(engine.dir()).toLowerCase();
  const here = engine.installed(),
    j = engine.job();
  const answering = container === "running" && here && (await engine.answers().catch(() => false));
  return { docker, container, mount, mine, here, answering, busy: j && !j.done ? j.step : "" };
}

/** Said when the container is there but isn't this copy's to change. */
export const shared = (l: Look) =>
  `SearXNG's container (${NAME}) is on this computer already${l.mount ? `, reading its settings from ${l.mount}` : ""}, but this copy of Archmarshal didn't set it up${l.mount && !l.mine ? " (another copy of Archmarshal did, or it's from before Archmarshal's folder moved)" : ""}. It's shared and isn't made again or changed from a chat: nothing was done. If the user wants this copy to search through it, they look at it in Settings → Web search.`;

export function describe(l: Look): string {
  const docker =
    l.docker === "missing"
      ? "Docker isn't installed."
      : l.docker === "stopped"
        ? "Docker is installed but not running."
        : "Docker is running.";
  const box =
    l.docker !== "ok"
      ? ""
      : !l.container
        ? ` There is no SearXNG container (${NAME}).`
        : ` SearXNG's container ${NAME} is ${l.container}${l.mine ? "" : `, reading another folder's settings (${l.mount}): it's shared with another copy of Archmarshal, or from before Archmarshal's folder moved`}.`;
  const set = l.here
    ? ` It's set up for this Archmarshal at ${engine.url()}${l.answering ? " and answers searches" : l.container === "running" ? ", running but not answering yet" : ""}.`
    : " It isn't set up for this Archmarshal.";
  return `Web search (SearXNG): ${docker}${box}${set}${l.busy ? ` Under way: ${l.busy}` : ""}`;
}

/** Waits for the set-up or start under way to finish (three minutes at most): how it ended. */
export async function waitJob(signal?: AbortSignal): Promise<string> {
  for (const t0 = Date.now(); Date.now() - t0 < 180_000 && !signal?.aborted;) {
    const j = engine.job();
    if (!j || j.done) return j?.error ? `It didn't work: ${j.error}` : j?.step || "Done.";
    await sleep(1000);
  }
  return `Still under way: ${engine.job()?.step || "…"} Settings → Web search shows how far it is.`;
}
