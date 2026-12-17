// Getting and running a model: Strata's launch in the background (its downloads paced by the proxy), or a build got
// from Hugging Face by Archmarshal itself and then started.
import type { ChildProcess } from "node:child_process";
import path from "node:path";
import { roomForStrata } from "../local";
import { DATA, writeSettings } from "../store";
import { getFile } from "../strata-hf";
import { limitBytes, strataProxy } from "../strata-net";
import { errMsg, spawnStrata, strata } from "./cli";
import { customs, saveCustoms } from "./customs";
import { strataDataDir, watchJob } from "./download";
import { launchArgs } from "./plan";
import { up } from "./serving";
import { cache, endJob, live, type Job } from "./state";

/** Downloads what the model still needs and serves it, in the background; the job says how far it is: Strata's last
 *  line, and while a file downloads, how much of it is here. */
export function launch(family: string, model: string, restart: boolean, id?: string, afresh = false) {
  if (live.job?.phase === "running") return;
  const mine: Job = (live.job = {
    family,
    model,
    ...(id ? { id } : {}),
    phase: "running",
    line: "Starting…",
    pct: null,
    file: "",
    done: 0,
    total: 0,
    rate: 0,
    log: [],
    error: "",
    started: Date.now(),
  });
  const watch = watchJob(mine);
  // (Strata never restarts a model that already serves these very choices, it only prints its address: started
  // afresh means stopped first.)
  // (And what Ollama or another server has loaded is taken out first: two at once don't fit the graphics card.)
  void (async () => {
    try {
      await roomForStrata();
    } catch (e) {
      if (mine.phase === "running") endJob(mine, errMsg(e));
      clearInterval(watch);
      return;
    }
    if (afresh && mine.phase === "running") {
      mine.line = "Stopping the model that runs…";
      await strata(["launch", "--stop"], 200_000);
    }
    // (Its downloads go through the pacing proxy, so the speed limit applies, also when it's changed meanwhile.)
    const proxy = await strataProxy().catch(() => "");
    if (mine.phase === "running" && live.job === mine) begin(proxy);
    else clearInterval(watch);
  })();
  function begin(proxy: string) {
    let child: ChildProcess;
    // --yes never restarts a model that is serving other choices; --restart does (asked for by a click on Run).
    try {
      child = spawnStrata(
        [...launchArgs(family, model), "--yes", "--no-tui", ...(restart ? ["--restart"] : [])],
        proxy ? { HTTPS_PROXY: proxy, NO_PROXY: "127.0.0.1,localhost,::1" } : {},
      );
    } catch (e) {
      endJob(mine, errMsg(e));
      return;
    }
    mine.proxied = !!proxy;
    live.child = child;
    const keep = (chunk: Buffer) => {
      for (const raw of chunk.toString("utf8").split(/[\r\n]+/)) {
        const line = raw
          .replace(/^\s*\[[!X]\]\s*/, "")
          .trim()
          .slice(0, 300);
        if (!line) continue;
        mine.line = line;
        mine.log.push(line);
        const of = line.match(/([\d.]+) of ([\d.]+) GB/),
          pct = line.match(/(\d{1,3}(?:\.\d+)?)\s?%/);
        if (!mine.file)
          mine.pct =
            of && Number(of[2])
              ? Math.min(100, (Number(of[1]) / Number(of[2])) * 100)
              : pct
                ? Math.min(100, Number(pct[1]))
                : /download/i.test(line)
                  ? mine.pct
                  : null;
      }
      mine.log.splice(0, Math.max(0, mine.log.length - 40));
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("error", (e) => {
      if (mine.phase === "running") endJob(mine, errMsg(e));
    });
    child.on("close", async (code) => {
      if (live.child === child) live.child = null;
      clearInterval(watch);
      cache.installed = null;
      cache.catalog = null;
      if (mine.phase !== "running") return;
      if (code === 0 && (await up())) {
        endJob(mine);
        // Remembered: this is the model started with Archmarshal when Settings says Strata starts by itself.
        writeSettings({ ai: { strataModel: `${family}/${model}` } });
        return;
      }
      // (Exit 0 without a server: Strata got the files but has no engine for this computer; its last lines say so.)
      endJob(mine, mine.log.slice(-2).join(" ") || `Strata stopped (exit code ${code}).`);
    });
  }
}

/** Gets a build from Hugging Face (going on where it stopped) as the job every view shows, then starts it in Strata. */
export async function getCustom(repo: string, file: string, size: number, label: string) {
  const data = await strataDataDir().catch(() => "");
  const dest = path.join(
    data ? path.join(data, "custom") : path.join(DATA, "strata-custom"),
    repo.replace("/", "__"),
    file,
  );
  const mine: Job = (live.job = {
    family: "",
    model: label,
    id: label,
    phase: "running",
    line: `Downloading ${file}…`,
    pct: 0,
    file,
    done: 0,
    total: size,
    rate: 0,
    nth: 1,
    log: [],
    error: "",
    started: Date.now(),
    proxied: true,
    hf: { repo, file, dest, size },
  });
  const ctrl = (live.abort = new AbortController());
  try {
    await getFile(repo, file, dest, {
      signal: ctrl.signal,
      limit: limitBytes,
      tell: (g) =>
        Object.assign(mine, {
          done: g.done,
          total: g.total || size,
          rate: g.rate,
          pct: g.total ? (g.done / g.total) * 100 : null,
        }),
    });
  } catch (e) {
    if (live.abort === ctrl) live.abort = undefined;
    // (Paused or cancelled: the route said so already. The partial file stays, to go on from.)
    if (mine.phase === "running") endJob(mine, errMsg(e));
    return;
  }
  if (live.abort === ctrl) live.abort = undefined;
  if (mine.phase !== "running") return;
  saveCustoms([...customs().filter((c) => c.label !== label), { label, repo, file, path: dest, size }]);
  cache.installed = null;
  endJob(mine);
  launch("", label, true, label);
}
