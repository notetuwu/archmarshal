// Installing Strata itself, by running the command its README gives, hidden, keeping the last lines it prints.
import { spawn } from "node:child_process";
import { errMsg, strataBin } from "./cli";
import { cache } from "./state";

// ---- Installing Strata itself -------------------------------------------------------------------------------------------

/** The install command Strata's README gives for this system (its Terminal: no administrator rights, in your own folder). */
export const INSTALL_COMMAND =
  process.platform === "win32"
    ? "irm -TimeoutSec 120 https://github.com/Niko1221/Strata/releases/latest/download/install.ps1 | iex"
    : "curl -fsSL --connect-timeout 15 --max-time 120 https://github.com/Niko1221/Strata/releases/latest/download/install.sh -o install.sh && sh install.sh";
export const install = {
  phase: "idle" as "idle" | "running" | "done" | "error",
  log: [] as string[],
  error: "",
  started: 0,
};

/** Runs Strata's own Windows install command in the background (hidden window), keeping the last lines it prints. */
export function installStrata() {
  if (install.phase === "running") return;
  Object.assign(install, { phase: "running", log: [], error: "", started: Date.now() });
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND],
    { windowsHide: true },
  );
  const keep = (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split(/\r?\n/))
      if (line.trim()) install.log.push(line.trim().slice(0, 300));
    install.log.splice(0, Math.max(0, install.log.length - 30));
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.on("error", (e) => {
    install.phase = "error";
    install.error = errMsg(e);
  });
  child.on("close", (code) => {
    if (install.phase !== "running") return;
    cache.version = null;
    cache.installed = null;
    cache.catalog = null;
    cache.dataDir = null;
    if (strataBin()) {
      install.phase = "done";
      return;
    }
    install.phase = "error";
    install.error =
      code === 0
        ? "The installer finished, but Strata wasn't found. Try the installer from its releases page."
        : install.log.slice(-1)[0] || `The installer stopped (exit code ${code}).`;
  });
}
