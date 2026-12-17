// Ollama the program here: where it's installed, whether it answers, starting it hidden, and the graphics card.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSettings } from "../store";
import { url } from "./common";

/** How to start Ollama here: [command, args], or null if it isn't installed where Ollama puts itself. */
export function ollamaLauncher(): [string, string[]] | null {
  const exists = (p: string) => {
    try {
      const s = fs.statSync(p);
      return s.isFile() || s.isDirectory();
    } catch {
      return false;
    }
  };
  if (process.platform === "win32") {
    for (const dir of [
      path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama"),
      path.join(process.env.ProgramFiles || "", "Ollama"),
    ]) {
      // The bare server first: it has no window at all. The tray app can pop one open, so it's only the fallback.
      if (exists(path.join(dir, "ollama.exe"))) return [path.join(dir, "ollama.exe"), ["serve"]];
      if (exists(path.join(dir, "ollama app.exe"))) return [path.join(dir, "ollama app.exe"), []];
    }
    return null;
  }
  if (process.platform === "darwin") {
    for (const app of ["/Applications/Ollama.app", path.join(os.homedir(), "Applications", "Ollama.app")])
      if (exists(app)) return ["open", ["-a", app]];
  }
  for (const dir of ["/usr/local/bin", "/usr/bin", "/opt/homebrew/bin", path.join(os.homedir(), ".local", "bin")]) {
    if (exists(path.join(dir, "ollama"))) return [path.join(dir, "ollama"), ["serve"]];
  }
  return null;
}
export const ollamaInstalled = () => !!ollamaLauncher();
export const running = () =>
  fetch(`${url()}/api/tags`, { signal: AbortSignal.timeout(800) }).then(
    (r) => r.ok,
    () => false,
  );

let starting: Promise<boolean> | null = null;
let lastTry = 0;
export function startOllama(asked: boolean): Promise<boolean> {
  if (starting) return starting;
  starting = (async () => {
    if (await running()) return true;
    if (!asked && !readSettings().ai.autoStart.ollama) return false;
    // Only the default local address: another one may be another machine.
    const launcher = /^http:\/\/(127\.0\.0\.1|localhost):11434$/.test(url()) ? ollamaLauncher() : null;
    if (!launcher || (!asked && Date.now() - lastTry < 120_000)) return false;
    lastTry = Date.now();
    console.log("Ollama is installed but not running; starting it.");
    try {
      if (process.platform === "win32" && launcher[1][0] === "serve") {
        // Started by PowerShell with a hidden console, so the helpers Ollama starts don't each flash a console window.
        spawn(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "Start-Process -FilePath $env:PORTAL_OLLAMA -ArgumentList 'serve' -WindowStyle Hidden",
          ],
          { stdio: "ignore", windowsHide: true, env: { ...process.env, PORTAL_OLLAMA: launcher[0] } },
        );
      } else spawn(launcher[0], launcher[1], { stdio: "ignore", detached: true, windowsHide: true }).unref();
    } catch {
      return false;
    }
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (await running()) return true;
    }
    return false;
  })().finally(() => {
    starting = null;
  });
  return starting;
}

export interface GpuInfo {
  name: string;
  memGb: number;
  unified?: boolean;
}
/** The graphics card and its memory (NVIDIA via nvidia-smi), or a Mac's shared memory; null if unknown. */
export function gpuInfo(): Promise<GpuInfo | null> {
  if (process.platform === "darwin" && process.arch === "arm64")
    return Promise.resolve({
      name: "Apple Silicon (shared memory)",
      memGb: Math.round(os.totalmem() / 1024 ** 3),
      unified: true,
    });
  return new Promise((resolve) => {
    execFile(
      "nvidia-smi",
      ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
      { timeout: 4000, windowsHide: true },
      (err, out) => {
        if (err) return resolve(null);
        const [name, mib] = String(out)
          .trim()
          .split("\n")[0]
          .split(",")
          .map((s) => s.trim());
        resolve(name && Number(mib) ? { name, memGb: Math.round(Number(mib) / 1024) } : null);
      },
    );
  });
}
