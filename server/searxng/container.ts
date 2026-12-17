// SearXNG's container: what Docker says of it, whether it answers searches, its settings file, and setting it up,
// starting it again or removing it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { docker, dockerState, installDocker, startDocker } from "./docker";
import { DIR, IMAGE, NAME, STATE, freePort, installed, port, searxngUrl, setPort, sleep, type Job } from "./state";

export const containerState = async () => {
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
export const moved = async () => {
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
export async function answers() {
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
export async function install(j: Job) {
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
    setPort(p);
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

export async function uninstall(j: Job) {
  if ((await dockerState()) === "ok") {
    j.stage = "remove";
    j.step = "Removing SearXNG…";
    await docker(["rm", "-f", NAME]).catch(() => {});
    await docker(["rmi", IMAGE], 60000).catch(() => {}); // kept if something else uses it (an app's own SearXNG)
  } else if (installed()) throw new Error("Docker isn't running: start it so SearXNG can be removed, then try again");
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.rmSync(STATE, { force: true });
  setPort(null);
}
