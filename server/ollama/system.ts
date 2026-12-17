// What an update of Ollama reaches outside for (the tests put their own here): where it is, its version, its installer.
import { execFile, spawn } from "node:child_process";
import { INSTALL_COMMAND } from "./common";
import { ollamaLauncher } from "./program";

/** What an update reaches outside for; the tests put their own here. */
export const ollamaSystem = {
  launcher: ollamaLauncher,
  /** The version of the program on the disk (it answers this also when its server doesn't run). */
  programVersion: (): Promise<string> =>
    new Promise((resolve) => {
      const launcher = ollamaLauncher();
      if (!launcher) return resolve("");
      const exe =
        launcher[0] === "open"
          ? "/Applications/Ollama.app/Contents/Resources/ollama"
          : launcher[0].replace(/ollama app\.exe$/i, "ollama.exe");
      execFile(exe, ["--version"], { timeout: 10_000, windowsHide: true }, (_err, out, warn) => {
        const said = `${out}\n${warn}`;
        resolve(
          (said.match(/client version is (\d+\.\d+\.\d+)/) || said.match(/version is (\d+\.\d+\.\d+)/))?.[1] || "",
        );
      });
    }),
  /** Runs the install command in a hidden window, telling each line it prints; its exit code. */
  install: (onLine: (line: string) => void): Promise<number> =>
    new Promise((resolve, reject) => {
      // (PSModulePath from a newer PowerShell keeps Windows PowerShell from checking the installer's signature; the other
      // two would pin an old version or uninstall.)
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !/^(PSModulePath|OLLAMA_VERSION|OLLAMA_UNINSTALL)$/i.test(k)),
      );
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND],
        { windowsHide: true, env },
      );
      const keep = (chunk: Buffer) => {
        for (const line of chunk.toString("utf8").split(/[\r\n]+/))
          if (line.trim() && !/^(#< CLIXML|<Objs)/.test(line)) onLine(line.trim());
      };
      const stuck = setTimeout(() => {
        child.kill();
        reject(new Error("The installer didn't finish in 30 minutes, so it was stopped."));
      }, 30 * 60_000);
      child.stdout.on("data", keep);
      child.stderr.on("data", keep);
      child.on("error", (e) => {
        clearTimeout(stuck);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(stuck);
        resolve(code ?? -1);
      });
    }),
};
