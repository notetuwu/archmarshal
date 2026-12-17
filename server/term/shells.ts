// The shells this computer has (as the menu offers them), ssh's program, and small things every part of the terminals
// uses: the Windows flag, the error a person sees, and a size kept in bounds.
import fs from "node:fs";
import path from "node:path";

export const WIN = process.platform === "win32";

export class Bad extends Error {}

export const clamp = (n: unknown, or: number) => {
  const x = Number(n);
  return Number.isFinite(x) && x > 0 ? Math.min(500, Math.max(2, Math.floor(x))) : or;
};

export interface Shell {
  id: string;
  label: string;
  file: string;
  args: string[];
}

/** The shells offered in the menu, as found on this computer. */
let found: Shell[] | null = null;
export function shells(): Shell[] {
  if (found) return found;
  const list: Shell[] = [];
  const here = (p?: string) => !!p && fs.existsSync(p);
  if (WIN) {
    const sys = process.env.SystemRoot || "C:\\Windows";
    if (here(path.join(sys, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")))
      list.push({
        id: "powershell",
        label: "PowerShell",
        file: path.join(sys, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        args: [],
      });
    // (PowerShell 7, when it's installed: where it usually lands.)
    const pwsh = ["ProgramFiles", "ProgramFiles(x86)"]
      .map((k) => path.join(process.env[k] || "", "PowerShell", "7", "pwsh.exe"))
      .find(here);
    if (pwsh) list.push({ id: "pwsh", label: "PowerShell 7", file: pwsh, args: [] });
    // (Git Bash: where it usually lands, or next to the git that's on the PATH.)
    const bash =
      ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .map((k) => path.join(process.env[k] || "", "Git", "bin", "bash.exe"))
        .find(here) || gitBash();
    if (bash) list.push({ id: "gitbash", label: "Git Bash", file: bash, args: ["--login"] });
    if (here(path.join(sys, "System32", "cmd.exe")))
      list.push({ id: "cmd", label: "Command Prompt", file: path.join(sys, "System32", "cmd.exe"), args: [] });
  } else {
    const file = process.env.SHELL || "/bin/bash";
    list.push({ id: "shell", label: file.split("/").pop() || "Shell", file, args: [] });
  }
  return (found = list);
}
/** Git Bash found through the git on the PATH (git.exe sits in Git's cmd\ or bin\; bash.exe in bin\ or usr\bin\). */
export function gitBash(): string | undefined {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir || !fs.existsSync(path.join(dir, "git.exe"))) continue;
    for (const rel of ["bash.exe", "../bin/bash.exe", "../usr/bin/bash.exe"]) {
      const p = path.resolve(dir, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

export function sshExe(): string {
  if (!WIN) return "ssh";
  const win = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "OpenSSH", "ssh.exe");
  return fs.existsSync(win) ? win : "ssh";
}
