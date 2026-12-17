// Updating Ollama: the same command that installs it downloads ollama.com's signed installer and runs it silently,
// which closes Ollama, puts the new version in place and starts it again. Models and settings are kept.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { programUpdate } from "../program-update";
import { runStates } from "../runs";
import { compareVersions } from "../../shared/update";
import { remote, ollama, INSTALL_COMMAND, install } from "./common";
import { running, startOllama } from "./program";
import { pulls } from "./pulls";
import { ollamaSystem } from "./system";

/** Makes sure Ollama answers: starts it if it's installed but not running (at most every 2 minutes). Waits up to ~15 s.
 *  By itself it is only started when Settings says so; `asked` is the person asking for it (Start, or a download). */
export function ensureOllama(asked = false): Promise<boolean> {
  // (While it's being updated nothing starts it: its files are being replaced.)
  if (ollamaUpdate.running()) return ollamaUpdate.settled().then(() => ensureOllama(asked));
  return startOllama(asked);
}

async function latestOllama(): Promise<string> {
  const res = await fetch("https://api.github.com/repos/ollama/ollama/releases/latest", {
    headers: { "User-Agent": "local-model-manager", Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  const v = String(((await res.json()) as any)?.tag_name || "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error("GitHub didn't say which version is the latest.");
  return v;
}

const installedOllama = async () =>
  ((await running())
    ? String(
        (
          (await ollama("/api/version")
            .then((r) => r.json())
            .catch(() => ({}))) as any
        ).version || "",
      )
    : "") || ollamaSystem.programVersion();

/** A download of Ollama's that this server didn't start (its app, `ollama pull` in a terminal): a partial file of a
 *  model written in the last two minutes. */
function downloadingElsewhere(): boolean {
  const dir = path.join(process.env.OLLAMA_MODELS || path.join(os.homedir(), ".ollama", "models"), "blobs");
  try {
    return fs
      .readdirSync(dir)
      .some((n) => n.includes("-partial") && Date.now() - fs.statSync(path.join(dir, n)).mtimeMs < 120_000);
  } catch {
    return false;
  }
}

export const ollamaUpdate = programUpdate({
  key: "ollama",
  managed: () => !remote() && !!ollamaSystem.launcher(),
  canRun: process.platform === "win32",
  command: INSTALL_COMMAND,
  installed: installedOllama,
  async versions() {
    const [installed, latest] = await Promise.all([installedOllama(), latestOllama()]);
    if (!installed) throw new Error("Ollama didn't say which version it is.");
    return { installed, latest, newer: compareVersions(latest, installed) > 0 };
  },
  async blocked() {
    if (install.phase === "running") return "Ollama is being installed.";
    const pulling = [...pulls.values()].find((p) => !p.done);
    if (pulling) return `${pulling.name} is downloading. Update when it's done, or cancel it.`;
    if (downloadingElsewhere()) return "Ollama is downloading a model. Update when it's done.";
    if (
      runStates().some(
        (r) => (r.state === "working" || r.state === "waiting") && (!r.model || r.model.startsWith("ollama::")),
      )
    )
      return "A chat is working. Update when it's done, or stop it.";
    return "";
  },
  async update(tell) {
    const before = await installedOllama(),
      ran = await running();
    const want = await latestOllama().catch(() => "");
    const log: string[] = [];
    tell("Downloading the installer…", null);
    const code = await ollamaSystem.install((line) => {
      log.push(line.slice(0, 300));
      log.splice(0, Math.max(0, log.length - 30));
      const pct = line.match(/(\d{1,3}(?:\.\d+)?)\s?%/);
      tell(pct ? "Downloading the installer…" : line, pct ? Math.min(100, Number(pct[1])) : null);
    });
    if (code !== 0) throw new Error(log.slice(-3).join(" ") || `The installer stopped (exit code ${code}).`);
    const after = await ollamaSystem.programVersion();
    if (!after || (after === before && want && compareVersions(want, after) > 0))
      throw new Error(
        `The installer finished, but Ollama is still ${after || "not found"}. ${log.slice(-2).join(" ")}`.trim(),
      );
    // (The installer starts Ollama itself; one that ran before and hasn't come back in a while is started.)
    if (ran) {
      tell("Starting Ollama…", null);
      for (let i = 0; i < 20 && !(await running()); i++) await new Promise((r) => setTimeout(r, 500));
      if (!(await running()) && !(await startOllama(true)))
        throw new Error(`Ollama was updated to ${after}, but didn't start again. Start it above.`);
    }
  },
});
