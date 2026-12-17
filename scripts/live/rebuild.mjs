// The Rebuild button of the running copy: an update run apart from it, put back to the version before when it fails.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { answers, data, live, lockHash, read, root, run, self, win, write } from "./common.mjs";
import { start, stop } from "./server.mjs";
import { update } from "./update.mjs";

// The Rebuild button: an update asked for by the running copy itself. It goes on apart from it (the server it would stop
// is the one that started it: stopping takes the server's whole tree, so this starts itself again with no parent left
// and leaves at once), and how it went is kept in live.json (`rebuild`), which the page reads while it waits.
export async function rebuild() {
  if (!process.argv.includes("--apart") && !process.env.LIVE_REBUILD_APART) {
    fs.mkdirSync(path.join(data, "logs"), { recursive: true });
    // (A file of its own: cmd can't add to live.log while the running server holds it open, and then runs nothing.)
    const logFile = path.join(data, "logs", "live-rebuild.log");
    if (win) {
      // On Windows a process started as a child, detached or not, is found again by stop()'s taskkill /T through its
      // parents (seen: the rebuild was ended with the server, after building). Started by WMI, its parent is WMI's.
      const cmd = `cmd.exe /d /c ""${process.execPath}" "${self}" rebuild --apart > "${logFile}" 2>&1"`;
      const ps =
        "$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; " +
        "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:LIVE_CMD; CurrentDirectory = $env:LIVE_DIR; ProcessStartupInformation = $s }; " +
        'if ($r.ReturnValue -ne 0) { throw "Win32_Process.Create: $($r.ReturnValue)" }; $r.ProcessId';
      const pid = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
        env: { ...process.env, LIVE_CMD: cmd, LIVE_DIR: root },
        windowsHide: true,
        encoding: "utf8",
      }).trim();
      console.log(`Rebuilding apart from it (pid ${pid}); how it goes: ${logFile}`);
    } else {
      const log = fs.openSync(logFile, "w");
      spawn(process.execPath, [self, "rebuild", "--apart"], {
        cwd: root,
        detached: true,
        stdio: ["ignore", log, log],
      }).unref();
    }
    return;
  }
  const at = Date.now(),
    before = read().commit;
  write({ ...read(), rebuild: { at, state: "building" } });
  console.log(`--- Rebuild asked for, ${new Date(at).toLocaleString()} ---`);
  try {
    await update();
    write({ ...read(), rebuild: { at, state: "done" } });
  } catch (e) {
    let error = String(e.message || e).slice(0, 2000);
    // A build that fails stops before the running copy is touched. A new version that doesn't start is put back to
    // the one before (built again), so there's always one to use.
    if (!(await answers()) && before) {
      try {
        await stop();
        run("git", ["checkout", "--detach", "--force", before], live);
        // (Its packages too: a failed install may have left them half there.)
        run("npm", ["ci", "--no-audit", "--no-fund"], live);
        run("npx", ["vite", "build", "--logLevel", "warn"], live);
        write({
          ...read(),
          commit: before,
          lock: lockHash(),
        });
        await start();
        error += "\n\nThe version before is running again.";
      } catch (e2) {
        error += `\n\nPutting the version before back didn't work either: ${e2.message}`;
      }
    }
    write({ ...read(), rebuild: { at, state: "failed", error } });
    throw e;
  }
}
