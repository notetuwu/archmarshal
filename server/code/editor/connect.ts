// A page's WebSocket to a language server: the server started in the folder, its messages passed through with the
// protocol's "Content-Length" headers added and taken off.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { kitDir, node, onPath, ownIn, ready } from "./find";
import { running, stop, type Running } from "./running";
import { MOST, SERVERS, WIN, type Server } from "./servers";

let wss: WebSocketServer | null = null;

export function lspUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL) {
  const refuse = (status: string) => {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  };
  const s = SERVERS.find((x) => x.id === url.searchParams.get("server"));
  const raw = url.searchParams.get("root") || "";
  const root = raw && path.isAbsolute(raw) && !raw.includes("\0") ? path.resolve(raw) : "";
  let isDir = false;
  try {
    isDir = !!root && fs.statSync(root).isDirectory();
  } catch {
    /* not there */
  }
  if (!s || !isDir) return refuse("400 Bad Request");
  if (running.size >= MOST) return refuse("503 Service Unavailable");
  wss ??= new WebSocketServer({ noServer: true });
  wss.handleUpgrade(req, socket, head, (ws) => start(s, root, ws));
}

export function start(s: Server, root: string, ws: WebSocket) {
  /** Says to the page that the server is gone, and why (a notification of our own, then the socket closes). */
  const gone = (message: string) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ jsonrpc: "2.0", method: "archmarshal/exit", params: { message } }));
      ws.close(1000);
    }
  };
  if (!ready(s, root))
    return gone(s.kit ? `The ${s.name} language server isn't installed.` : `${s.cmd} isn't on the PATH.`);
  let proc: ChildProcess;
  const dir = s.kit ? kitDir(s.kit) : "";
  try {
    if (s.exe) proc = spawn(ownIn(s, root) || s.exe(dir), s.args, { cwd: root, windowsHide: true, stdio: "pipe" });
    else if (s.kit) {
      const n = node();
      proc = spawn(n.cmd, [path.join(dir, s.main!), ...s.args], {
        cwd: root,
        windowsHide: true,
        env: { ...process.env, ...n.env },
        stdio: "pipe",
      });
    } else {
      const exe = onPath(s.cmd!)!;
      proc = spawn(exe, s.args, { cwd: root, windowsHide: true, stdio: "pipe", shell: WIN && /\.cmd$/i.test(exe) });
    }
  } catch (e) {
    return gone(`It couldn't be started: ${(e as Error).message}`);
  }
  const r: Running = { server: s, proc, ws, done: false };
  running.add(r);
  let err = "";
  proc.stderr!.on("data", (d) => {
    err = (err + d).slice(-3000);
  });
  proc.on("error", (e) => {
    stop(r);
    gone(`It couldn't be started: ${e.message}`);
  });
  proc.on("exit", (code) => {
    const was = r.done;
    stop(r);
    if (!was)
      gone(
        `The ${s.name} language server stopped${code ? ` (code ${code})` : ""}.${err.trim() ? ` It said: ${err.trim().split("\n").slice(-3).join(" ").slice(0, 600)}` : ""}`,
      );
  });
  // Its output: "Content-Length: n\r\n…\r\n\r\n" and then n bytes of JSON, over and over.
  let buf: Buffer = Buffer.alloc(0);
  proc.stdout!.on("data", (d: Buffer) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    for (;;) {
      const end = buf.indexOf("\r\n\r\n");
      if (end < 0) break;
      const len = Number(/content-length:\s*(\d+)/i.exec(buf.subarray(0, end).toString("ascii"))?.[1]);
      if (!Number.isFinite(len)) {
        buf = buf.subarray(end + 4);
        continue;
      }
      if (buf.length < end + 4 + len) break;
      const msg = buf.subarray(end + 4, end + 4 + len).toString("utf8");
      buf = buf.subarray(end + 4 + len);
      if (ws.readyState === ws.OPEN) ws.send(msg);
    }
  });
  let inited = false;
  ws.on("message", (data) => {
    if (r.done) return;
    let text = data.toString();
    // The first message says how to start: what this side knows goes in (the folder as the one folder of the work, so
    // servers that want a list have one, and where TypeScript's own is).
    if (!inited && text.includes('"initialize"')) {
      try {
        const m = JSON.parse(text);
        if (m.method === "initialize") {
          inited = true;
          m.params = {
            ...m.params,
            processId: process.pid,
            workspaceFolders: m.params?.workspaceFolders ?? [{ uri: m.params?.rootUri, name: path.basename(root) }],
            ...(s.init
              ? { initializationOptions: { ...s.init(dir), ...(m.params?.initializationOptions || {}) } }
              : {}),
          };
          text = JSON.stringify(m);
        }
      } catch {
        /* sent as it is */
      }
    }
    try {
      proc.stdin!.write(`Content-Length: ${Buffer.byteLength(text, "utf8")}\r\n\r\n${text}`);
    } catch {
      /* it's going */
    }
  });
  const leave = () => stop(r);
  ws.on("close", leave);
  ws.on("error", leave);
}
