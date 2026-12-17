// Starting the browser itself and connecting to its page over the DevTools protocol.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { HOME, WIDTH, HEIGHT, type Browser, browsers, sleep, short } from "./state";
import { killTree, holdersOf, clear, end } from "./processes";
import { send, heard } from "./protocol";
import { browserPid, pageTarget } from "./debug-port";

/** Starts the browser and connects to its page. Throws why it couldn't, as one plain sentence. */
export async function launch(chatId: string, bin: string): Promise<Browser> {
  const name = /msedge|microsoft.edge/i.test(bin)
    ? "Microsoft Edge"
    : /chrome/i.test(bin)
      ? "Google Chrome"
      : `The browser (${bin})`;
  // A folder of its own for each start: one a browser that was lost still holds can't stand in the way.
  const dir = path.join(HOME, `${chatId.replace(/[^\w-]/g, "_")}-${Date.now().toString(36)}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "owner"), String(process.pid));
  } catch (e) {
    throw new Error(`its folder (${dir}) couldn't be made: ${(e as Error).message}.`);
  }
  // (Edge may start itself anew, to leave a compatibility layer of Windows behind, and end the process started here at
  // once: the browser then runs on without anyone knowing it. Told not to; and if it does all the same, it's found by
  // its folder, below.)
  const child = spawn(
    bin,
    [
      "--headless=new",
      "--disable-gpu",
      "--remote-debugging-port=0",
      `--user-data-dir=${dir}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "--mute-audio",
      "--disable-features=Translate,msEdgeFirstRunExperience,OptimizationHints",
      ...(name === "Microsoft Edge" ? ["--edge-skip-compat-layer-relaunch"] : []),
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32" },
  );
  let said = "",
    failed = "",
    pid = 0,
    ended = 0;
  child.stderr?.on("data", (c) => {
    said = (said + c).slice(-4000);
  });
  child.once("error", (e) => {
    failed = `${name} couldn't be run (${e.message}).`;
  });
  child.once("exit", (code) => {
    ended = Date.now();
    if (code) failed = `${name} ended as soon as it started (exit code ${code})`;
  });
  const lastSaid = () => {
    const l = said
      .trim()
      .split("\n")
      .filter((x) => !/DevTools listening/.test(x))
      .pop();
    return l ? `: “${short(l, 200)}”` : "";
  };
  try {
    // The port it chose: written into its folder once it listens (and said on its error output). (Ended without a
    // fault: it started itself anew, and that one writes the port all the same.)
    let port = 0;
    for (let i = 0; i < 150 && !port && !failed && !(ended && Date.now() - ended > 10_000); i++) {
      await sleep(100);
      try {
        port = Number(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]) || 0;
      } catch {
        /* not yet */
      }
      if (!port) port = Number(/DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(said)?.[1]) || 0;
    }
    if (failed) throw new Error(`${failed.replace(/\.$/, "")}${lastSaid()}.`);
    if (!port) throw new Error(`${name} didn't open its port for being driven within 15 seconds${lastSaid()}.`);
    // Its own process (the one started here, or the one it started in its place), so it can be ended.
    const v: any = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3000) }).then(
      (r) => r.json(),
      () => null,
    );
    if (!v?.webSocketDebuggerUrl) throw new Error(`${name} started but doesn't answer on its port (${port}).`);
    pid = (await browserPid(v.webSocketDebuggerUrl)) || (child.exitCode === null ? child.pid || 0 : 0);
    const target = await pageTarget(port);
    if (!target) throw new Error(`${name} started but has no page to show.`);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((ok, no) => {
      const t = setTimeout(() => no(new Error(`${name} started but its page didn't answer.`)), 8000);
      ws.onopen = () => {
        clearTimeout(t);
        ok();
      };
      ws.onerror = () => {
        clearTimeout(t);
        no(new Error(`${name} started but its page couldn't be reached.`));
      };
    });
    const b: Browser = {
      chatId,
      child,
      pid,
      dir,
      ws,
      next: 0,
      asks: new Map(),
      errors: [],
      failed: [],
      loading: new Map(),
      lastNet: Date.now(),
      doc: "",
      status: 0,
      url: "about:blank",
      frame: String(target.id || ""),
      onLoad: null,
      dialogs: [],
      width: WIDTH,
      height: HEIGHT,
      gone: false,
      line: Promise.resolve(),
    };
    ws.onmessage = (m) => {
      let d: any;
      try {
        d = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (d.id) {
        const a = b.asks.get(d.id);
        if (a) {
          b.asks.delete(d.id);
          clearTimeout(a.timer);
          if (d.error) a.fail(new Error(String(d.error.message || "The browser refused.")));
          else a.done(d.result || {});
        }
      } else if (d.method) heard(b, d.method, d.params || {});
    };
    ws.onclose = () => end(b);
    if (pid === child.pid) child.once("exit", () => end(b));
    try {
      for (const domain of ["Page", "Runtime", "Network", "Log"]) await send(b, `${domain}.enable`);
      await send(b, "Emulation.setDeviceMetricsOverride", {
        width: WIDTH,
        height: HEIGHT,
        deviceScaleFactor: 1,
        mobile: false,
      });
    } catch (e) {
      end(b);
      throw new Error(`${name} started but didn't take its settings (${(e as Error).message}).`);
    }
    browsers.set(chatId, b);
    return b;
  } catch (e) {
    killTree(pid);
    killTree(child.pid || 0);
    // (One that started itself anew and was never heard from: found by its folder, which is this start's alone.)
    if (!pid) for (const lost of await holdersOf([dir])) killTree(lost);
    setTimeout(() => clear(dir), 800).unref();
    throw e;
  }
}
