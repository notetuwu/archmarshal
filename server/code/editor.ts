// The code editor's server part: the language servers that make it understand code (completion, errors as you type,
// go to definition, rename), and the keyboard shortcuts the person changed (shared/editor.ts says what goes over the
// line; the page's side is src/code/lsp.ts and src/commands.ts).
//
// A language server is a program of its own that speaks the Language Server Protocol over its stdin and stdout. The
// page talks to one over a WebSocket (`/api/code/lsp/ws?server=…&root=…`), and this passes the messages through,
// adding and taking off the protocol's "Content-Length" headers. Each connection is a process of its own, started
// in the folder and ended when the page lets go of it. TypeScript and JavaScript are TypeScript 7's own server (the
// native one, `tsc --lsp`): the folder's own TypeScript when it has 7 or later, else one downloaded. That one and
// those for Python (pyright) and CSS, HTML and JSON are downloaded with npm into the data folder when the person asks
// for them (Settings → Language servers, or the editor's status bar); rust-analyzer, gopls and clangd are the
// person's own, found on the PATH.
//
//   GET    /api/code/lsp?root=            what's there (for a folder: its own TypeScript counts) → LspList
//   GET    /api/code/lsp/real?path=       a file's path as the disk spells it (servers may write it in small letters)
//   POST   /api/code/lsp/<id>/install     downloads a server (and the others that come in the same package)
//   DELETE /api/code/lsp/<id>             removes a downloaded one
//   GET    /api/code/keys                 the shortcuts the person changed   → {bindings}
//   PUT    /api/code/keys {bindings}      saves them
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type { KeyBindings, LspList, LspServerInfo } from "../../shared/editor";
import { DATA } from "../store";

const WIN = process.platform === "win32";
const LSP_DIR = path.join(DATA, "lsp");
const KEYS_FILE = path.join(DATA, "keybindings.json");
/** How many language servers may run at once (each is a program, some of them big). */
const MOST = 12;

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** What npm installs: one folder each under data/lsp, which may hold several servers (the web one has three). */
const KITS: Record<string, { pkgs: string[]; size: number }> = {
  typescript: { pkgs: ["typescript"], size: 30 },
  pyright: { pkgs: ["pyright"], size: 20 },
  web: { pkgs: ["vscode-langservers-extracted"], size: 12 },
};

interface Server {
  id: string;
  name: string;
  exts: string[];
  /** A downloaded one: its kit, and the script run with Node from the kit's folder, or a program of its own in it
   *  (`exe`, given the kit's folder, or a folder with its own copy); and what it's told as it starts. */
  kit?: string;
  main?: string;
  exe?: (dir: string) => string;
  init?: (dir: string) => object;
  /** One on the PATH: the program's name. */
  cmd?: string;
  args: string[];
}
const SERVERS: Server[] = [
  // (TypeScript 7 is a program of its own, in a package for each system, which npm picks.)
  {
    id: "typescript",
    name: "TypeScript and JavaScript",
    exts: ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"],
    kit: "typescript",
    args: ["--lsp", "--stdio"],
    exe: (dir) =>
      path.join(
        dir,
        "node_modules",
        "@typescript",
        `typescript-${process.platform}-${process.arch}`,
        "lib",
        WIN ? "tsc.exe" : "tsc",
      ),
  },
  {
    id: "python",
    name: "Python (Pyright)",
    exts: ["py", "pyi"],
    kit: "pyright",
    main: "node_modules/pyright/langserver.index.js",
    args: ["--stdio"],
  },
  {
    id: "css",
    name: "CSS, SCSS and Less",
    exts: ["css", "scss", "less"],
    kit: "web",
    main: "node_modules/vscode-langservers-extracted/bin/vscode-css-language-server",
    args: ["--stdio"],
  },
  {
    id: "html",
    name: "HTML",
    exts: ["html", "htm"],
    kit: "web",
    main: "node_modules/vscode-langservers-extracted/bin/vscode-html-language-server",
    args: ["--stdio"],
    init: () => ({ provideFormatter: true, embeddedLanguages: { css: true, javascript: true } }),
  },
  {
    id: "json",
    name: "JSON",
    exts: ["json", "jsonc"],
    kit: "web",
    main: "node_modules/vscode-langservers-extracted/bin/vscode-json-language-server",
    args: ["--stdio"],
    init: () => ({ provideFormatter: true }),
  },
  { id: "rust", name: "Rust (rust-analyzer)", exts: ["rs"], cmd: "rust-analyzer", args: [] },
  { id: "go", name: "Go (gopls)", exts: ["go"], cmd: "gopls", args: [] },
  {
    id: "c",
    name: "C and C++ (clangd)",
    exts: ["c", "h", "cpp", "cc", "cxx", "hpp", "hh", "hxx"],
    cmd: "clangd",
    args: [],
  },
];

const kitDir = (kit: string) => path.join(LSP_DIR, kit);
/** A program on the PATH (on Windows also its .exe or .cmd). */
function onPath(name: string, exts = WIN ? [".exe", ".cmd"] : [""]): string | null {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}
/** What runs a downloaded server's script: this Node when the server runs on a plain Node (while developing), else a
 *  Node on the PATH, else the installed program itself, which acts as Node when told to (packaging/start.cjs). */
function node(): { cmd: string; env: Record<string, string> } {
  if (/^node(\.exe)?$/i.test(path.basename(process.execPath))) return { cmd: process.execPath, env: {} };
  const own = onPath("node", WIN ? [".exe"] : [""]);
  return own ? { cmd: own, env: {} } : { cmd: process.execPath, env: { ARCHMARSHAL_AS_NODE: "1" } };
}
const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
/** The folder's own copy of a server (its own TypeScript 7), when it has one. */
const ownIn = (s: Server, root?: string) => (s.exe && root && isFile(s.exe(root)) ? s.exe(root) : null);
const ready = (s: Server, root?: string) =>
  s.kit
    ? !!ownIn(s, root) || isFile(s.exe ? s.exe(kitDir(s.kit)) : path.join(kitDir(s.kit), s.main!))
    : !!onPath(s.cmd!);

// ---- Downloads ----
const installing = new Map<string, Promise<void>>();
const failed = new Map<string, string>();
const versionIn = (dir: string, p: string) => {
  try {
    return `${p} ${JSON.parse(fs.readFileSync(path.join(dir, "node_modules", p, "package.json"), "utf8")).version}`;
  } catch {
    return p;
  }
};
const versions = (kit: string) => KITS[kit].pkgs.map((p) => versionIn(kitDir(kit), p)).join(", ");
function list(root?: string): LspList {
  return {
    npm: !!onPath("npm", WIN ? [".cmd", ".exe"] : [""]),
    servers: SERVERS.map((s): LspServerInfo => {
      const own = ownIn(s, root),
        kitReady = !!s.kit && ready(s);
      return {
        id: s.id,
        name: s.name,
        exts: s.exts,
        source: s.kit ? "download" : "path",
        ready: ready(s, root),
        ...(s.kit && installing.has(s.kit) ? { installing: true } : {}),
        ...(s.kit && failed.has(s.kit)
          ? { error: failed.get(s.kit) }
          : !s.kit && !ready(s)
            ? { error: `${s.cmd} isn't on the PATH.` }
            : {}),
        what: own
          ? `the folder's own ${versionIn(root!, "typescript")}`
          : s.kit
            ? kitReady
              ? versions(s.kit)
              : KITS[s.kit].pkgs.join(", ")
            : s.cmd!,
        ...(s.kit ? { size: KITS[s.kit].size } : {}),
      };
    }),
  };
}
function install(id: string): Promise<void> {
  const s = SERVERS.find((x) => x.id === id);
  if (!s?.kit) throw new Bad(400, "That one isn't a download: install it yourself, so it's on the PATH.");
  const kit = s.kit,
    npm = onPath("npm", WIN ? [".cmd", ".exe"] : [""]);
  if (!npm)
    throw new Bad(
      400,
      "Installing it needs npm, which comes with Node.js. Install Node.js from nodejs.org, then try again.",
    );
  const was = installing.get(kit);
  if (was) return was;
  failed.delete(kit);
  const dir = kitDir(kit);
  const job = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: `archmarshal-lsp-${kit}`,
          private: true,
          description: "A language server for Archmarshal's code editor",
        },
        null,
        2,
      ),
    );
    // (npm is a .cmd on Windows: run through the shell, with nothing but fixed words on its line.)
    const child = spawn(
      WIN ? "npm" : npm,
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--no-package-lock",
        "--omit=dev",
        "--loglevel=error",
        ...KITS[kit].pkgs.map((p) => `${p}@latest`),
      ],
      { cwd: dir, shell: WIN, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
    );
    let err = "";
    child.stderr!.on("data", (d) => {
      err = (err + d).slice(-2000);
    });
    child.on("error", (e) => reject(e));
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(err.trim().split("\n").filter(Boolean).slice(-3).join(" ") || `npm stopped with code ${code}.`),
          ),
    );
  })
    .catch((e) => {
      failed.set(kit, `It couldn't be installed: ${(e as Error).message}`);
    })
    .finally(() => installing.delete(kit));
  installing.set(kit, job);
  return job;
}
function remove(id: string) {
  const s = SERVERS.find((x) => x.id === id);
  if (!s?.kit) throw new Bad(400, "That one isn't a download: it's a program of your own.");
  if (installing.has(s.kit)) throw new Bad(409, "It's being installed right now.");
  for (const r of running) if (r.server.kit === s.kit) stop(r);
  fs.rmSync(kitDir(s.kit), { recursive: true, force: true });
  failed.delete(s.kit);
}

// ---- Running ones: a process per page connection ----
interface Running {
  server: Server;
  proc: ChildProcess;
  ws: WebSocket;
  done: boolean;
}
const running = new Set<Running>();
let wss: WebSocketServer | null = null;

/** Ends a server: its input closes (which asks it to stop), and if it's still there a moment later it is ended with
 *  what it started (tsserver, under TypeScript's). */
function stop(r: Running) {
  if (r.done) return;
  r.done = true;
  running.delete(r);
  try {
    r.proc.stdin?.end();
  } catch {
    /* gone */
  }
  const pid = r.proc.pid;
  setTimeout(() => {
    if (r.proc.exitCode == null && pid) kill(pid);
  }, 1500).unref();
}
function kill(pid: number) {
  if (WIN) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else
    try {
      process.kill(pid);
    } catch {
      /* gone */
    }
}
process.on("exit", () => {
  for (const r of running) if (r.proc.pid && r.proc.exitCode == null) kill(r.proc.pid);
});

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

function start(s: Server, root: string, ws: WebSocket) {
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

// ---- Keyboard shortcuts ----
function readKeys(): KeyBindings {
  try {
    return cleanKeys(JSON.parse(fs.readFileSync(KEYS_FILE, "utf8")).bindings);
  } catch {
    return {};
  }
}
function cleanKeys(raw: unknown): KeyBindings {
  const out: KeyBindings = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, keys] of Object.entries(raw).slice(0, 500)) {
    if (!/^[\w.-]{1,80}$/.test(id) || !Array.isArray(keys)) continue;
    out[id] = keys.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 60).slice(0, 4);
  }
  return out;
}
function writeKeys(bindings: KeyBindings) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${KEYS_FILE}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ bindings }, null, 2));
  fs.renameSync(tmp, KEYS_FILE);
}

/** The REST half: the language servers and the shortcuts. */
export async function handleEditor(
  method: string,
  p: string,
  q: URLSearchParams,
  b: any,
  reply: (status: number, body: unknown) => void,
): Promise<boolean> {
  try {
    if (p === "/api/code/keys" && method === "GET") {
      reply(200, { bindings: readKeys() });
      return true;
    }
    if (p === "/api/code/keys" && method === "PUT") {
      const k = cleanKeys(b?.bindings);
      writeKeys(k);
      reply(200, { bindings: k });
      return true;
    }
    if (p === "/api/code/lsp/real" && method === "GET") {
      const raw = q.get("path") || "";
      let real = "";
      try {
        if (path.isAbsolute(raw) && !raw.includes("\0")) real = fs.realpathSync.native(raw);
      } catch {
        /* not there */
      }
      reply(real ? 200 : 404, real ? { path: real } : { error: "That isn't there." });
      return true;
    }
    if (p === "/api/code/lsp" && method === "GET") {
      const r = q.get("root") || "";
      reply(200, list(r && path.isAbsolute(r) && !r.includes("\0") ? path.resolve(r) : undefined));
      return true;
    }
    const one = p.match(/^\/api\/code\/lsp\/([\w-]+)(\/install)?$/);
    if (one && method === "POST" && one[2]) {
      await install(one[1]);
      reply(200, list());
      return true;
    }
    if (one && method === "DELETE" && !one[2]) {
      remove(one[1]);
      reply(200, list());
      return true;
    }
    return false;
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
    return true;
  }
}
