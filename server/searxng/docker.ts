// Docker as SearXNG needs it: its command, whether it's installed and running, starting Docker Desktop, and installing
// it with winget on Windows.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { errMsg, sleep, type Job } from "./state";

const DESKTOP_DIR = path.join(process.env.ProgramFiles || "C:\\Program Files", "Docker", "Docker");
/** Docker's command: its full path on Windows, so it's found right after installing (before PATH is refreshed). */
const dockerBin = () => {
  const full = path.join(DESKTOP_DIR, "resources", "bin", "docker.exe");
  return process.platform === "win32" && fs.existsSync(full) ? full : "docker";
};
export const docker = (args: string[], ms = 20000) =>
  new Promise<string>((resolve, reject) =>
    execFile(dockerBin(), args, { timeout: ms, windowsHide: true, maxBuffer: 4 << 20 }, (err, out, errOut) =>
      err
        ? reject(new Error((errOut || err.message).trim().split("\n").pop() || "docker failed"))
        : resolve(out.trim()),
    ),
  );

/** "missing": no Docker; "stopped": Docker is installed but its engine isn't running; "ok". */
export async function dockerState(): Promise<"missing" | "stopped" | "ok"> {
  try {
    await docker(["version", "--format", "{{.Server.Version}}"], 8000);
    return "ok";
  } catch (e) {
    return /not recognized|ENOENT|not found/i.test(errMsg(e)) ? "missing" : "stopped";
  }
}

/** Starts Docker Desktop on Windows and waits up to two minutes for its engine. */
export async function startDocker() {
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
export async function installDocker(j: Job) {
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
