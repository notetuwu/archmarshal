// A start of Strata's that goes on without this server (it was started again meanwhile): found and taken up as the job.
import { spawn } from "node:child_process";
import path from "node:path";
import { writeSettings } from "../store";
import { strataBin } from "./cli";
import { watchJob } from "./download";
import { up } from "./serving";
import { endJob, live, type Job } from "./state";

/** A start of Strata's that goes on without this server knowing of it (the server was started again meanwhile, while
 *  developing or after a crash; Strata's own program keeps downloading and starting): taken up again as the job, so
 *  Settings and the chats show how far it is, until that program ends. */
/** A start of this Strata's that runs as a program now ("pid|command line"), "" when none: the one in STRATA_DATA_DIR
 *  when that's set, so a copy of Archmarshal for trying things out never sees the real one's. Windows only. */
export function launchProcess(): Promise<string> {
  const bin = strataBin();
  if (process.platform !== "win32" || !bin) return Promise.resolve("");
  const home = path.dirname(path.dirname(bin)).toLowerCase();
  const ps =
    "Get-CimInstance Win32_Process -Filter \"name='python.exe'\" | Where-Object { $_.CommandLine -like '*strata.py*launch*' -and $_.CommandLine -notlike '*--stop*' -and $_.CommandLine -notlike '*--plan*' } | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }";
  return new Promise((resolve) => {
    const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.on("error", () => resolve(""));
    child.on("close", () => resolve((out.split(/\r?\n/).find((l) => l.toLowerCase().includes(home)) || "").trim()));
  });
}
function adoptRunning() {
  if (live.job) return;
  void launchProcess().then((ours) => {
    const [pidText, line = ""] = ours.split("|"),
      pid = Number(pidText);
    const family = /--family\s+(\S+)/.exec(line)?.[1] || "",
      model = /--model\s+(\S+)/.exec(line)?.[1] || "";
    if (!pid || !model || live.job) return;
    const mine: Job = (live.job = {
      family,
      model,
      phase: "running",
      line: "Going on with the start that was under way…",
      pct: null,
      file: "",
      done: 0,
      total: 0,
      rate: 0,
      log: [],
      error: "",
      started: Date.now(),
    });
    watchJob(mine);
    // (Its program's lines don't reach this server any more: its end is seen by it being gone.)
    const ended = setInterval(async () => {
      if (mine.phase !== "running") return clearInterval(ended);
      try {
        process.kill(pid, 0);
        return;
      } catch {
        /* gone */
      }
      clearInterval(ended);
      if (await up()) {
        endJob(mine);
        mine.line = "Running";
        writeSettings({ ai: { strataModel: `${family}/${model}` } });
      } else endJob(mine, "Strata's start ended without a model running. Look at Settings → Local models → Strata.");
    }, 3000);
    ended.unref();
  });
}
adoptRunning();
