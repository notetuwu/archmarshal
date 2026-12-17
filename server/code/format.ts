// Formatting with Prettier, as an editor with the Prettier extension does it (the page's side is
// src/code/ext/format.ts). A file is formatted by the folder's own Prettier when it has one (in a node_modules found
// walking up from the file), so its version, its plugins and its settings (.prettierrc in any of its forms,
// package.json's "prettier", .editorconfig, .prettierignore) are the ones that count; else by one downloaded into the
// data folder when the person asks for it (Settings → Code editor → Formatting). Prettier runs in a program of its
// own (Node, as the language servers do: server/code/editor.ts), one for each Prettier, kept a while for the next file;
// the page sends the text as it is in the editor, saved or not, and gets the formatted text back.
//
//   GET    /api/code/x/format?root=        which Prettier there is: downloaded, the folder's own  → FormatInfo
//   POST   /api/code/x/format {root, path, text, range?: [from, to]}
//            → {text, by, version} | {skip: "none" | "unknown" | "ignored"} | 422 {error, line?, col?}
//   POST   /api/code/x/format/install      downloads Prettier (with npm)  → FormatInfo
//   DELETE /api/code/x/format              removes the downloaded one     → FormatInfo
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

type Reply = (status: number, body: unknown) => void;
/** What the page is told of the Prettiers there are. */
export interface FormatInfo {
  /** npm can be run (the download can be installed). */
  npm: boolean;
  download: { ready: boolean; version?: string; installing?: boolean; error?: string; size: number };
  /** The folder's own (for `root`, when asked with one): its version, or null for none. */
  own?: string | null;
  /** The folders formatted in lately, and their own Prettier's version (null: none, the download is used). */
  folders: { root: string; own: string | null }[];
}

const WIN = process.platform === "win32";
const DIR = path.join(DATA, "prettier");
/** How long one file may take (the first in a while starts Prettier and its plugins too). */
const LIMIT_MS = 15_000;
/** A Prettier left with nothing to do is ended after this long. */
const IDLE_MS = 180_000;
/** Larger texts aren't formatted (the editor opens files up to 2 MB). */
const MAX_TEXT = 4 * 1024 * 1024;

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---- Staying inside the folder (as server/code/workspace.ts does) ----
const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};
function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  if (!isDir(root)) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}
/** A file in the folder, on disk: refused when it leaves the folder (by "..", or through a link or junction). */
function fileIn(root: string, raw: unknown): string {
  const out = () => new Bad(400, "That path is outside the folder.");
  if (typeof raw !== "string" || !raw || raw.includes("\0")) throw new Bad(400, "Say which file.");
  if (raw.split(/[\\/]+/).includes("..")) throw out();
  const full = path.resolve(root, raw);
  if (full === root || !within(root, full)) throw out();
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  for (let probe = full; ; probe = path.dirname(probe)) {
    let there: string | null = null;
    try {
      fs.lstatSync(probe);
      there = fs.realpathSync(probe);
    } catch (e) {
      if ((e as { code?: string }).code !== "ENOENT") throw out();
    }
    if (there != null) {
      if (!within(real, there)) throw out();
      break;
    }
    if (path.dirname(probe) === probe || !within(root, path.dirname(probe))) break;
  }
  return full;
}

// ---- Which Prettier ----
/** A program on the PATH (on Windows also its .exe or .cmd). */
function onPath(name: string, exts = WIN ? [".exe", ".cmd"] : [""]): string | null {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}
/** What runs Prettier: as editor.ts runs a language server's script (this Node while developing, else a Node on the
 *  PATH, else the installed program itself acting as Node: packaging/start.cjs). */
function node(): { cmd: string; env: Record<string, string> } {
  if (/^node(\.exe)?$/i.test(path.basename(process.execPath))) return { cmd: process.execPath, env: {} };
  const own = onPath("node", WIN ? [".exe"] : [""]);
  return own ? { cmd: own, env: {} } : { cmd: process.execPath, env: { ARCHMARSHAL_AS_NODE: "1" } };
}
const versionOf = (pkg: string): string | null => {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version || "") || null;
  } catch {
    return null;
  }
};
/** The folder's own Prettier: in a node_modules beside the file or in one of the folders above it (as Node finds a
 *  package), the package's folder. */
function ownFrom(dir: string): string | null {
  for (let d = dir; ; d = path.dirname(d)) {
    const pkg = path.join(d, "node_modules", "prettier");
    if (isFile(path.join(pkg, "package.json"))) return pkg;
    if (path.dirname(d) === d) return null;
  }
}
const downloaded = () => {
  const pkg = path.join(DIR, "node_modules", "prettier");
  return isFile(path.join(pkg, "package.json")) ? pkg : null;
};
/** The .prettierignore that counts for a file: the nearest one above it, inside the folder. */
function ignoreFor(root: string, file: string): string | undefined {
  for (let d = path.dirname(file); within(root, d); d = path.dirname(d)) {
    const p = path.join(d, ".prettierignore");
    if (isFile(p)) return p;
    if (d === root || path.dirname(d) === d) break;
  }
  return undefined;
}
/** The folders formatted in lately (for Settings to say whose Prettier is used): where a folder's own Prettier is, or
 *  the folder itself when it has none. */
const recent: string[] = [];
const noteRoot = (root: string) => {
  const i = recent.indexOf(root);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(root);
  recent.length = Math.min(recent.length, 5);
};

// ---- The program that runs it ----
// It's written into the data folder (so the installed app, whose server is one bundled file, has it too) and run with
// the Prettier package's folder; it takes one request a line on its input and answers each on a line of its output.
const RUNNER = `// Archmarshal's Prettier runner (server/code/format.ts writes this file; changes to it are overwritten).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const pkg = process.argv[2];
const version = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version;
const major = parseInt(version, 10) || 0;
let loaded;
async function prettier() {
  if (!loaded) loaded = (async () => {
    // (Its own entry, as a require from the folder that holds its node_modules finds it.)
    const entry = createRequire(path.join(path.dirname(path.dirname(pkg)), "noop.js")).resolve("prettier");
    const m = await import(pathToFileURL(entry).href);
    return m.default && typeof m.default.format === "function" ? m.default : m;
  })();
  return loaded;
}
async function one(q) {
  const p = await prettier();
  p.clearConfigCache?.();
  const info = await p.getFileInfo(q.file, { resolveConfig: true, ...(q.ignore ? { ignorePath: major >= 3 ? [q.ignore] : q.ignore } : {}) });
  if (info.ignored) return { skip: "ignored" };
  if (!info.inferredParser) return { skip: "unknown" };
  const config = (await p.resolveConfig(q.file, { editorconfig: true })) || {};
  const range = q.range ? { rangeStart: q.range[0], rangeEnd: q.range[1] } : {};
  // (The editor holds its text with "\\n" for line ends, and puts the file's own back as it saves.)
  const text = await p.format(q.text, { ...config, filepath: q.file, ...range, endOfLine: "lf" });
  return { text };
}
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  let q;
  try { q = JSON.parse(line); } catch { return; }
  try { send({ id: q.id, version, ...(await one(q)) }); }
  catch (e) {
    const loc = e && e.loc && (e.loc.start || e.loc);
    const first = String((e && e.message) || e).split("\\n")[0].replace(/\\s*\\(\\d+:\\d+\\)\\s*$/, "");
    send({ id: q.id, version, error: first, ...(loc && loc.line ? { line: loc.line, col: loc.column } : {}) });
  }
});
`;
function runnerFile(): string {
  const file = path.join(DIR, "runner.mjs");
  let now = "";
  try {
    now = fs.readFileSync(file, "utf8");
  } catch {
    /* not written yet */
  }
  if (now !== RUNNER) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, RUNNER);
  }
  return file;
}

interface Answer {
  text?: string;
  skip?: string;
  error?: string;
  line?: number;
  col?: number;
  version?: string;
}
interface Worker {
  key: string;
  proc: ChildProcess;
  waiting: Map<number, { done: (a: Answer) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>;
  idle?: NodeJS.Timeout;
  err: string;
}
const workers = new Map<string, Worker>();
let nextId = 1;

function end(w: Worker, why: string) {
  if (workers.get(w.key) === w) workers.delete(w.key);
  clearTimeout(w.idle);
  for (const x of w.waiting.values()) {
    clearTimeout(x.timer);
    x.fail(new Error(why));
  }
  w.waiting.clear();
  try {
    w.proc.kill();
  } catch {
    /* gone */
  }
}
process.on("exit", () => {
  for (const w of workers.values())
    try {
      w.proc.kill();
    } catch {
      /* gone */
    }
});

function worker(pkg: string, cwd: string): Worker {
  // (One for each Prettier and version: one updated in its node_modules gets a new one.)
  const key = `${pkg}@${versionOf(pkg)}`,
    was = workers.get(key);
  if (was && was.proc.exitCode == null) return was;
  const n = node();
  const proc = spawn(n.cmd, [runnerFile(), pkg], {
    cwd,
    windowsHide: true,
    env: { ...process.env, ...n.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const w: Worker = { key, proc, waiting: new Map(), err: "" };
  workers.set(key, w);
  proc.stdin!.on("error", () => {
    /* it's gone: "exit" says so */
  });
  let buf = "";
  proc.stdout!.setEncoding("utf8");
  proc.stdout!.on("data", (d: string) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      let a: Answer & { id?: number };
      try {
        a = JSON.parse(line);
      } catch {
        continue;
      }
      const x = a.id != null ? w.waiting.get(a.id) : undefined;
      if (!x) continue;
      w.waiting.delete(a.id!);
      clearTimeout(x.timer);
      x.done(a);
    }
    if (!w.waiting.size) {
      clearTimeout(w.idle);
      w.idle = setTimeout(() => end(w, "It was ended."), IDLE_MS);
      w.idle.unref();
    }
  });
  proc.stderr!.on("data", (d) => {
    w.err = (w.err + d).slice(-2000);
  });
  proc.on("error", (e) => end(w, `Prettier couldn't be started: ${e.message}`));
  proc.on("exit", (code) =>
    end(
      w,
      `Prettier stopped${code ? ` (code ${code})` : ""}.${w.err.trim() ? ` It said: ${w.err.trim().split("\n").slice(-3).join(" ").slice(0, 400)}` : ""}`,
    ),
  );
  return w;
}
function ask(
  pkg: string,
  cwd: string,
  q: { file: string; text: string; ignore?: string; range?: [number, number] },
): Promise<Answer> {
  const w = worker(pkg, cwd);
  clearTimeout(w.idle);
  const id = nextId++;
  return new Promise<Answer>((done, fail) => {
    const timer = setTimeout(() => {
      w.waiting.delete(id);
      end(w, "Prettier took too long, and was stopped.");
      fail(new Error(`Prettier took longer than ${LIMIT_MS / 1000} seconds, and was stopped.`));
    }, LIMIT_MS);
    w.waiting.set(id, { done, fail, timer });
    w.proc.stdin!.write(JSON.stringify({ id, ...q }) + "\n");
  });
}

// ---- The download ----
let installing: Promise<void> | null = null;
let failed = "";
function info(root?: string): FormatInfo {
  const pkg = downloaded();
  return {
    npm: !!onPath("npm", WIN ? [".cmd", ".exe"] : [""]),
    download: {
      ready: !!pkg,
      ...(pkg ? { version: versionOf(pkg) || undefined } : {}),
      ...(installing ? { installing: true } : {}),
      ...(failed && !installing ? { error: failed } : {}),
      size: 8,
    },
    ...(root
      ? {
          own: (() => {
            const p = ownFrom(root);
            return p ? versionOf(p) : null;
          })(),
        }
      : {}),
    folders: recent.filter(isDir).map((r) => {
      const p = ownFrom(r);
      return { root: r, own: p ? versionOf(p) : null };
    }),
  };
}
function install(): Promise<void> {
  const npm = onPath("npm", WIN ? [".cmd", ".exe"] : [""]);
  if (!npm)
    throw new Bad(
      400,
      "Installing it needs npm, which comes with Node.js. Install Node.js from nodejs.org, then try again.",
    );
  if (installing) return installing;
  failed = "";
  installing = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(
      path.join(DIR, "package.json"),
      JSON.stringify(
        { name: "archmarshal-prettier", private: true, description: "Prettier, for Archmarshal's code editor" },
        null,
        2,
      ),
    );
    // (npm is a .cmd on Windows: run through the shell, with nothing but fixed words on its line.)
    const child = spawn(
      WIN ? "npm" : npm,
      ["install", "--no-audit", "--no-fund", "--no-package-lock", "--omit=dev", "--loglevel=error", "prettier@latest"],
      { cwd: DIR, shell: WIN, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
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
      failed = `It couldn't be installed: ${(e as Error).message}`;
    })
    .finally(() => {
      installing = null;
    });
  return installing;
}
function remove() {
  if (installing) throw new Bad(409, "It's being installed right now.");
  const pkg = path.join(DIR, "node_modules", "prettier");
  for (const w of workers.values()) if (w.key.startsWith(`${pkg}@`)) end(w, "It was removed.");
  fs.rmSync(path.join(DIR, "node_modules"), { recursive: true, force: true });
  failed = "";
}

// ---- Formatting one file ----
async function format(b: any): Promise<[number, unknown]> {
  const root = rootOf(b?.root),
    file = fileIn(root, b?.path);
  if (typeof b?.text !== "string") throw new Bad(400, "Say what the text is.");
  if (b.text.length > MAX_TEXT) return [200, { skip: "big" }];
  let range: [number, number] | undefined;
  if (Array.isArray(b.range)) {
    const [a, z] = b.range.map(Number);
    if (!Number.isInteger(a) || !Number.isInteger(z) || a < 0 || z < a || z > b.text.length)
      throw new Bad(400, "That stretch isn't in the text.");
    range = [a, z];
  }
  const own = ownFrom(path.dirname(file)),
    pkg = own || downloaded();
  noteRoot(own ? path.dirname(path.dirname(own)) : root);
  if (!pkg) return [200, { skip: "none" }];
  // (Its plugins and settings are looked for from the folder that has its node_modules, as the command would.)
  const a = await ask(pkg, own ? path.dirname(path.dirname(own)) : root, {
    file,
    text: b.text,
    ignore: ignoreFor(root, file),
    range,
  });
  const by = own ? "own" : "download",
    version = a.version || versionOf(pkg) || "";
  if (a.error) return [422, { error: a.error, line: a.line, col: a.col, by, version }];
  if (a.skip) return [200, { skip: a.skip, by, version }];
  return [200, { text: a.text, by, version }];
}

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "GET") {
      const r = query.get("root") || "";
      reply(200, info(r ? rootOf(r) : undefined));
      return true;
    }
    if (rest === "" && method === "POST") {
      const [status, out] = await format(body);
      reply(status, out);
      return true;
    }
    if (rest === "" && method === "DELETE") {
      remove();
      reply(200, info());
      return true;
    }
    if (rest === "/install" && method === "POST") {
      await install();
      reply(200, info());
      return true;
    }
    return false;
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
    return true;
  }
}
