// Installing Ollama on Windows: its own install command, run hidden, keeping the last lines it prints.
import { spawn } from "node:child_process";
import { errMsg, INSTALL_COMMAND, install } from "./common";
import { ollamaInstalled } from "./program";
import { ensureOllama } from "./update";

/** Runs Ollama's own Windows install command in the background (hidden window), keeping the last lines it prints. */
export function installOllama() {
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
  child.on("close", async (code) => {
    if (install.phase !== "running") return;
    if (code === 0 && (ollamaInstalled() || (await ensureOllama(true)))) {
      await ensureOllama(true);
      install.phase = "done";
      return;
    }
    install.phase = "error";
    install.error =
      code === 0
        ? "The installer finished, but Ollama wasn't found. Try the download from ollama.com."
        : `The installer stopped (exit code ${code}).`;
  });
}
