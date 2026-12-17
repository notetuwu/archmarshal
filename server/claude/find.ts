// Finding Claude Code's CLI on this computer, and the environment it's started with (the plan's login, never a key).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let found: { bin: string | null; at: number } | null = null;
/** The CLI: CLAUDE_BIN, the PATH, the usual install folders, then the one that comes with the VS Code extension.
 *  Remembered: found for as long as it's there, not found for half a minute (it may be installed meanwhile). */
export function findClaude(): string | null {
  // (Found: kept while the file is still there. The one that comes with the VS Code extension goes when that updates.)
  if (found && (found.bin ? fs.existsSync(found.bin) || !!process.env.CLAUDE_BIN : Date.now() - found.at < 30_000))
    return found.bin;
  found = { bin: lookUp(), at: Date.now() };
  return found.bin;
}
function lookUp(): string | null {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  try {
    const out = execFileSync(process.platform === "win32" ? "where" : "which", ["claude"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 5000,
    })
      .split(/\r?\n/)
      .filter(Boolean);
    const exe = out.find((p) => /\.exe$/i.test(p)) || out[0];
    if (exe) return exe;
  } catch {
    /* not on the PATH */
  }
  const home = os.homedir();
  const usual =
    process.platform === "win32"
      ? [path.join(home, ".local", "bin", "claude.exe"), path.join(home, ".claude", "local", "claude.exe")]
      : [
          path.join(home, ".local", "bin", "claude"),
          path.join(home, ".claude", "local", "claude"),
          "/opt/homebrew/bin/claude",
          "/usr/local/bin/claude",
        ];
  const hit = usual.find((p) => fs.existsSync(p));
  if (hit) return hit;
  const extDir = path.join(home, ".vscode", "extensions");
  try {
    const bin = process.platform === "win32" ? "claude.exe" : "claude";
    return (
      fs
        .readdirSync(extDir)
        .filter((d) => d.startsWith("anthropic.claude-code-"))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        .map((d) => path.join(extDir, d, "resources", "native-binary", bin))
        .find((p) => fs.existsSync(p)) || null
    );
  } catch {
    return null;
  }
}

/** The plan's login, never an API key from the environment (that would be billed per use). */
export function planEnv() {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  return env;
}
