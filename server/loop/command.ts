// Running the project's own commands in the copy, hidden, and finding out what listens on this computer's ports.
import { spawn } from "node:child_process";
import net from "node:net";

/** Runs one of the project's own commands in the copy, hidden, for so long at most; what it wrote, the end of it. */
export function command(
  cmd: string,
  cwd: string,
  ms: number,
  o: { env?: Record<string, string>; said?: (out: string) => void; signal?: AbortSignal } = {},
): Promise<{ ok: boolean; out: string; late: boolean }> {
  return new Promise((done) => {
    let out = "",
      late = false,
      over = false;
    const child = spawn(cmd, {
      cwd,
      shell: true,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1", ...o.env },
    });
    const kill = () => {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform === "win32") {
        try {
          spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" }).on(
            "error",
            () => child.kill(),
          );
        } catch {
          child.kill();
        }
      } else child.kill();
    };
    const end = (ok: boolean) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", stop);
      kill();
      done({ ok, out: out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim(), late });
    };
    const stop = () => end(false);
    const timer = setTimeout(() => {
      late = true;
      end(false);
    }, ms);
    if (o.signal?.aborted) return void end(false);
    o.signal?.addEventListener("abort", stop, { once: true });
    const keep = (c: Buffer) => {
      out = (out + c.toString("utf8")).slice(-12_000);
      o.said?.(out);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (err) => {
      out += String(err.message);
      end(false);
    });
    child.on("close", (code) => end(code === 0));
  });
}

export const freePort = () =>
  new Promise<number>((done) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => done(p));
    });
    s.on("error", () => done(0));
  });
export const answers = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(3000) }).then(
    () => true,
    () => false,
  );
export const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}[^\s"'`<>)\]]*/g;

/** The ports of this computer that something listens on now; null when that can't be found out. */
export async function listening(): Promise<Set<string> | null> {
  const res = await command(
    process.platform === "win32" ? "netstat -ano -p tcp" : "(ss -ltn || netstat -ltn) 2>/dev/null",
    process.cwd(),
    15_000,
  );
  const found = [
    ...res.out.matchAll(/[:.](\d{2,5})\s+\S+\s+(?:LISTENING|\d+\s+LISTEN)|LISTEN\s+\d+\s+\d+\s+\S*:(\d{2,5})\s/g),
  ].map((m) => m[1] || m[2]);
  return res.ok && found.length ? new Set(found) : null;
}
