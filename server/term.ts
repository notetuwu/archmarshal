// Terminals: real shells on this computer (@lydell/node-pty — ConPTY on Windows), kept running here while the page is
// on another view or being reloaded, with their output streamed over a WebSocket (`/api/term/ws?id=…`; the page's part
// is src/term/). The last half-megabyte of a session is kept to replay to a page that attaches late, so a terminal
// "keeps what was in it". Saved terminals (data/terminals.json) open from the sidebar with a click — an SSH session
// included; a password kept for one (data/term-secrets.json, encrypted with Windows' own DPAPI and never sent to the
// page) is typed into the session with Enter at the question. Only this computer's own pages reach any of it (main.ts
// checks before the API and before the WebSocket is upgraded).
import * as cp from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { spawn, type IPty } from "@lydell/node-pty";
import { WebSocketServer, type WebSocket } from "ws";
import type { SavedTerm, TermInfo } from "../shared/term";
import { DATA } from "./store";

const WIN = process.platform === "win32";
const FILE = path.join(DATA, "terminals.json");
/** How much of a session's output is kept, to replay to a page that attaches late. */
const KEEP = 512_000;
/** How many sessions may run at once (each is a real shell on the person's computer). */
const MOST = 32;
/** An ended session with nobody watching is forgotten after this long. */
const FORGIVE = 600_000;

class Bad extends Error {}

const clamp = (n: unknown, or: number) => {
  const x = Number(n);
  return Number.isFinite(x) && x > 0 ? Math.min(500, Math.max(2, Math.floor(x))) : or;
};

interface Shell {
  id: string;
  label: string;
  file: string;
  args: string[];
}

/** The shells offered in the menu, as found on this computer. */
let found: Shell[] | null = null;
function shells(): Shell[] {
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
function gitBash(): string | undefined {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir || !fs.existsSync(path.join(dir, "git.exe"))) continue;
    for (const rel of ["bash.exe", "../bin/bash.exe", "../usr/bin/bash.exe"]) {
      const p = path.resolve(dir, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

function sshExe(): string {
  if (!WIN) return "ssh";
  const win = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "OpenSSH", "ssh.exe");
  return fs.existsSync(win) ? win : "ssh";
}

// The saved terminals: a JSON file of its own, written whole (a terminal is a small list; this keeps it simple).
const readSaved = (): SavedTerm[] => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")).saved || [];
  } catch {
    return [];
  }
};
function writeSaved(list: SavedTerm[]) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${FILE}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ saved: list }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

/** What a saved entry is made of, checked: an SSH one needs an address and a user; a local one's shell and folder
 *  are kept only when they're real (the shell among the ones found). */
function savedFrom(b: any, id: string): SavedTerm {
  const kind = b.kind === "ssh" ? "ssh" : "local";
  const out: SavedTerm = { id, kind, name: "" };
  if (kind === "ssh") {
    out.host = String(b.host || "").trim();
    out.user = String(b.user || "").trim();
    const port = Number(b.port) || 22;
    if (!out.host) throw new Bad("An SSH terminal needs the address it goes to.");
    if (!/^[^\s@:]+$/.test(out.host)) throw new Bad("That address doesn't look right (a name or an IP, nothing else).");
    if (!/^[^\s@]+$/.test(out.user)) throw new Bad("An SSH terminal needs the user to go as.");
    if (port < 1 || port > 65535) throw new Bad("That port isn't a port.");
    if (port !== 22) out.port = port;
  } else {
    out.shell = String(b.shell || "");
    if (out.shell && !shells().some((s) => s.id === out.shell)) throw new Bad("That shell isn't on this computer.");
    const folder = String(b.folder || "").trim();
    if (folder && !(fs.existsSync(folder) && fs.statSync(folder).isDirectory()))
      throw new Bad("That folder isn't here.");
    if (folder) out.folder = folder;
  }
  const name = String(b.name ?? "")
    .trim()
    .slice(0, 60);
  out.name =
    name ||
    (kind === "ssh" ? `${out.user}@${out.host}` : shells().find((s) => s.id === out.shell)?.label || "Terminal");
  return out;
}

// ---- The stored passwords: ----
// A password is encrypted with Windows' own DPAPI (this user on this computer) before it touches the disk, kept apart
// from the list it belongs to (data/term-secrets.json). It never goes to the page: when a session asks for one, the
// page sends {t:"auth"} over that session's WebSocket and the password is typed into the terminal here. Decrypted
// passwords live in memory only, until the server restarts. (Off Windows there is no DPAPI: kept as it is, in the
// 0600 file.)
const SECRET_FILE = path.join(DATA, "term-secrets.json");
const readSecrets = (): Record<string, string> => {
  try {
    return JSON.parse(fs.readFileSync(SECRET_FILE, "utf8"));
  } catch {
    return {};
  }
};
function writeSecrets(map: Record<string, string>) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${SECRET_FILE}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map), { mode: 0o600 });
  fs.renameSync(tmp, SECRET_FILE);
}

const PS = path.join(
  process.env.SystemRoot || "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);
const DPAPI = {
  protect:
    "Add-Type -AssemblyName System.Security; $s = [Console]::In.ReadToEnd(); [Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect([System.Text.Encoding]::UTF8.GetBytes($s), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)))",
  unprotect:
    "Add-Type -AssemblyName System.Security; $s = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect($s, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)))",
};
/** Runs a (static) PowerShell command with `input` on its standard input — the password never rides the command line. */
function ps(script: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = cp.spawn(PS, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
    let out = "",
      err = "";
    p.stdout?.on("data", (d) => {
      out += d;
    });
    p.stderr?.on("data", (d) => {
      err += d;
    });
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(err.trim() || `powershell exited with ${code}`)),
    );
    p.stdin?.end(input);
  });
}
const encrypt = (pw: string) => (WIN ? ps(DPAPI.protect, pw) : Promise.resolve(pw));
const decrypt = (stored: string) => (WIN ? ps(DPAPI.unprotect, stored) : Promise.resolve(stored));

/** The passwords decrypted this run, so a session that asks twice doesn't ask PowerShell twice. */
const secretCache = new Map<string, string>();
async function secretOf(savedId: string): Promise<string | undefined> {
  const hit = secretCache.get(savedId);
  if (hit !== undefined) return hit;
  const stored = readSecrets()[savedId];
  if (!stored) return undefined;
  const pw = await decrypt(stored);
  secretCache.set(savedId, pw);
  return pw;
}

/** The password a save asked for, encrypted (undefined: none given, or an empty one). Throws before anything is
 *  written if it can't be encrypted, so a bad one keeps the entry out too. */
async function passwordIn(b: any): Promise<string | undefined> {
  const pw = b?.password === undefined ? undefined : String(b.password);
  if (!pw) return undefined;
  if (pw.length > 1000) throw new Bad("That password is too long.");
  return encrypt(pw);
}
function storeSecret(id: string, enc: string, pw: string) {
  const map = readSecrets();
  map[id] = enc;
  secretCache.set(id, pw);
  writeSecrets(map);
}

interface Session {
  id: string;
  title: string;
  kind: "local" | "ssh";
  savedId?: string;
  shellId?: string;
  folder: string;
  pty: IPty;
  startedAt: number;
  alive: boolean;
  exitCode?: number;
  deadAt?: number;
  /** The last of its output, to replay to a page that attaches late. */
  chunks: Buffer[];
  kept: number;
  clients: Set<WebSocket>;
  /** Who else reads its output as it comes (a chat's command, server/own/terminals.ts); null when it ended. */
  taps: Set<(text: string | null) => void>;
  /** The chat that last ran a command in it (termUse). */
  chat?: { id: string; title: string; busy: boolean };
}
const sessions = new Map<string, Session>();

const info = (s: Session): TermInfo => ({
  id: s.id,
  title: s.title,
  kind: s.kind,
  ...(s.savedId ? { savedId: s.savedId } : {}),
  ...(s.shellId ? { shell: s.shellId } : {}),
  folder: s.folder,
  alive: s.alive,
  ...(s.exitCode !== undefined ? { exitCode: s.exitCode } : {}),
  cols: s.pty.cols,
  rows: s.pty.rows,
  startedAt: s.startedAt,
  ...(s.chat ? { chat: { ...s.chat } } : {}),
});

function start(b: any): Session {
  if ([...sessions.values()].filter((s) => s.alive).length >= MOST)
    throw new Bad(`${MOST} terminals are already open; close one first.`);
  let file: string,
    args: string[],
    title: string,
    kind: "local" | "ssh",
    folder: string,
    savedId: string | undefined,
    shellId: string | undefined;
  if (b.savedId) {
    const saved = readSaved().find((e) => e.id === b.savedId);
    if (!saved) throw new Bad("That saved terminal is gone; save it again.");
    savedId = saved.id;
    kind = saved.kind;
    if (kind === "ssh") {
      file = sshExe();
      args = ["-p", String(saved.port || 22), `${saved.user}@${saved.host}`];
      title = saved.name;
      folder = os.homedir();
    } else {
      const sh = shells().find((s) => s.id === saved.shell) || shells()[0];
      if (!sh) throw new Bad("No shell was found on this computer.");
      file = sh.file;
      args = sh.args;
      title = saved.name;
      shellId = sh.id;
      folder = saved.folder && fs.existsSync(saved.folder) ? saved.folder : os.homedir();
    }
  } else {
    const sh = shells().find((s) => s.id === b.shell) || shells()[0];
    if (!sh) throw new Bad("No shell was found on this computer.");
    file = sh.file;
    args = sh.args;
    title = sh.label;
    kind = "local";
    shellId = sh.id;
    folder = b.folder && fs.existsSync(b.folder) && fs.statSync(b.folder).isDirectory() ? b.folder : os.homedir();
  }
  let pty: IPty;
  try {
    pty = spawn(file, args, {
      name: "xterm-256color",
      cols: clamp(b.cols, 80),
      rows: clamp(b.rows, 24),
      cwd: folder,
      env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
    });
  } catch (e) {
    throw new Bad(`It couldn't start: ${(e as Error).message}`);
  }
  const s: Session = {
    id: crypto.randomUUID(),
    title,
    kind,
    savedId,
    shellId,
    folder,
    pty,
    startedAt: Date.now(),
    alive: true,
    chunks: [],
    kept: 0,
    clients: new Set(),
    taps: new Set(),
  };
  pty.onData((d) => {
    const buf = Buffer.from(d, "utf8");
    s.chunks.push(buf);
    s.kept += buf.length;
    while (s.kept > KEEP && s.chunks.length > 1) s.kept -= s.chunks.shift()!.length;
    for (const c of s.clients) if (c.readyState === c.OPEN) c.send(buf);
    for (const t of s.taps) {
      try {
        t(d);
      } catch {
        /* the reader's own trouble */
      }
    }
  });
  pty.onExit(({ exitCode }) => {
    s.alive = false;
    s.exitCode = exitCode;
    s.deadAt = Date.now();
    for (const c of s.clients) if (c.readyState === c.OPEN) c.send(JSON.stringify({ t: "exit", code: exitCode }));
    for (const t of s.taps) {
      try {
        t(null);
      } catch {
        /* the reader's own trouble */
      }
    }
  });
  sessions.set(s.id, s);
  return s;
}

function kill(s: Session) {
  sessions.delete(s.id);
  try {
    s.pty.kill();
  } catch {
    /* already gone */
  }
  for (const c of s.clients) if (c.readyState === c.OPEN) c.send(JSON.stringify({ t: "gone" }));
}

// An ended session nobody watches is forgotten after a while (a reloaded page that comes back for it sees it gone).
const reaper = setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions)
    if (!s.alive && s.clients.size === 0 && s.deadAt && now - s.deadAt > FORGIVE) sessions.delete(id);
}, 60_000);
reaper.unref?.();
/** Ends every shell (and what it started), for a server that's about to exit. On Windows not with the pty's own kill:
 *  that forks node-pty's helper with this program (in the installed app Archmarshal.exe, which started a whole second
 *  Archmarshal in its place), then closes the console, which can hang for ever; the old version stuck there and an
 *  update's swap waited on it for ever. taskkill ends the shells' trees, and their consoles go with them. */
export function endAllShells() {
  const list = [...sessions.values()];
  sessions.clear();
  if (process.platform !== "win32") {
    for (const s of list) {
      try {
        s.pty.kill();
      } catch {
        /* gone */
      }
    }
    return;
  }
  const pids = list
    .filter((s) => s.alive)
    .map((s) => s.pty.pid)
    .filter(Boolean);
  if (pids.length) {
    try {
      cp.spawnSync("taskkill", ["/T", "/F", ...pids.flatMap((p) => ["/PID", String(p)])], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5000,
      });
    } catch {
      /* gone */
    }
  }
}
// The shells end with the server (a rebuild, a stop); nothing of them is left running.
process.on("exit", endAllShells);

/** Types the saved terminal's password (and Enter) into its session, when the person presses Enter at a password
 *  question. The password never goes to the page — only the fact that it was typed, or that there is none. */
async function typePassword(s: Session, ws: WebSocket) {
  const say = (text: string) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: "note", text }));
  };
  try {
    const pw = s.savedId ? await secretOf(s.savedId) : undefined;
    if (!pw) {
      say("No password is kept for this terminal — keep one in its dialog, and Enter types it at the question.");
      return;
    }
    if (s.alive) s.pty.write(pw + "\r");
  } catch {
    say("The kept password couldn't be read.");
  }
}

// ---- For a chat's own tools (server/own/terminals.ts): the same sessions and kept terminals the page has. ----
// Nothing here reads or hands on a kept password, and nothing makes or changes an SSH terminal.

export const termShells = () => shells().map(({ id, label }) => ({ id, label }));
export const termKept = (): SavedTerm[] => readSaved();
export const termSessions = (): TermInfo[] => [...sessions.values()].map(info);
/** Opens a session as the drawer's + or a kept one's click does (its tab shows up in the drawer). */
export function termOpen(b: { savedId?: string; shell?: string; folder?: string }): TermInfo {
  try {
    return info(start(b));
  } catch (e) {
    throw e instanceof Bad ? new Error(e.message) : e;
  }
}
/** Keeps a shell in a folder in the left bar, as the drawer's save button does. Only a shell on this computer. */
export function termKeep(b: { name?: string; shell?: string; folder?: string }): SavedTerm {
  try {
    const list = readSaved(),
      s = savedFrom({ kind: "local", name: b.name, shell: b.shell, folder: b.folder }, crypto.randomUUID());
    if (list.some((e) => e.name === s.name)) throw new Bad(`A terminal is already kept as "${s.name}".`);
    list.push(s);
    writeSaved(list);
    return s;
  } catch (e) {
    throw e instanceof Bad ? new Error(e.message) : e;
  }
}
/** The last of a session's output, as it came (with the terminal's own escape codes). */
export function termOutput(id: string): string | null {
  const s = sessions.get(id);
  return s ? Buffer.concat(s.chunks).toString("utf8") : null;
}
/** Types into a session, as keys pressed in it. */
export function termType(id: string, text: string) {
  const s = sessions.get(id);
  if (!s || !s.alive) throw new Error("That terminal isn't running (any more).");
  s.pty.write(text);
}
/** Marks the chat that runs a command in a session (busy), or ran the last one (not busy): the tab shows it. */
export function termUse(id: string, chat: { id: string; title: string }, busy: boolean) {
  const s = sessions.get(id);
  if (s) s.chat = { id: chat.id, title: chat.title, busy };
}
/** Reads a session's output as it comes; null once it ended. Returns how to stop reading. */
export function termTap(id: string, read: (text: string | null) => void): () => void {
  const s = sessions.get(id);
  if (!s) throw new Error("That terminal is gone.");
  s.taps.add(read);
  return () => {
    s.taps.delete(read);
  };
}

/** The WebSocket upgrade for `/api/term/ws?id=…` (main.ts has checked it's this computer before calling). */
let wss: WebSocketServer | null = null;
export function termUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL) {
  const s = sessions.get(url.searchParams.get("id") || "");
  if (!s) {
    socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  wss ??= new WebSocketServer({ noServer: true });
  wss.handleUpgrade(req, socket, head, (ws) => {
    s.clients.add(ws);
    ws.send(
      JSON.stringify({ t: "hello", alive: s.alive, ...(s.exitCode !== undefined ? { exitCode: s.exitCode } : {}) }),
    );
    // (What happened in it so far, as it happened.)
    for (const c of s.chunks) if (ws.readyState === ws.OPEN) ws.send(c);
    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        if (s.alive) s.pty.write(data as Buffer);
        return;
      }
      try {
        const m = JSON.parse(data.toString());
        if (m.t === "resize") s.pty.resize(clamp(m.cols, 80), clamp(m.rows, 24));
        else if (m.t === "auth") void typePassword(s, ws);
      } catch {
        /* not for us */
      }
    });
    const leave = () => s.clients.delete(ws);
    ws.on("close", leave);
    ws.on("error", leave);
  });
}

/** The REST half of /api/term: the shells, the saved terminals (with a password kept for one), and the sessions. */
export async function handleTerm(
  method: string,
  p: string,
  url: URL,
  b: any,
  reply: (status: number, body: unknown) => void,
): Promise<boolean> {
  try {
    if (p === "/api/term/shells" && method === "GET") {
      reply(200, { shells: shells().map(({ id, label }) => ({ id, label })) });
      return true;
    }
    if (p === "/api/term/secrets" && method === "GET") {
      reply(200, { ids: Object.keys(readSecrets()) });
      return true;
    }
    const secret = p.match(/^\/api\/term\/secrets\/([\w-]+)$/);
    if (secret && method === "DELETE") {
      const map = readSecrets();
      if (!map[secret[1]]) throw new Bad("No password is kept for that terminal.");
      delete map[secret[1]];
      secretCache.delete(secret[1]);
      writeSecrets(map);
      reply(200, { ok: true, ids: Object.keys(map) });
      return true;
    }
    if (p === "/api/term/saved" && method === "GET") {
      reply(200, { saved: readSaved() });
      return true;
    }
    if (p === "/api/term/saved" && method === "POST") {
      const list = readSaved(),
        s = savedFrom(b, crypto.randomUUID());
      if (list.some((e) => e.name === s.name)) throw new Bad(`A terminal is already saved as "${s.name}".`);
      const enc = await passwordIn(b);
      list.push(s);
      writeSaved(list);
      if (enc) storeSecret(s.id, enc, String(b.password));
      reply(200, { saved: list, ids: Object.keys(readSecrets()) });
      return true;
    }
    const one = p.match(/^\/api\/term\/saved\/([\w-]+)$/);
    if (one) {
      const list = readSaved(),
        i = list.findIndex((e) => e.id === one[1]);
      if (i < 0) throw new Bad("That saved terminal is gone.");
      if (method === "PATCH") {
        const next = savedFrom(b, list[i].id);
        if (list.some((e, j) => j !== i && e.name === next.name))
          throw new Bad(`A terminal is already saved as "${next.name}".`);
        const enc = await passwordIn(b);
        list[i] = next;
        writeSaved(list);
        if (enc) storeSecret(next.id, enc, String(b.password));
        reply(200, { saved: list, ids: Object.keys(readSecrets()) });
        return true;
      }
      if (method === "DELETE") {
        list.splice(i, 1);
        writeSaved(list);
        const map = readSecrets();
        if (map[one[1]]) {
          delete map[one[1]];
          secretCache.delete(one[1]);
          writeSecrets(map);
        }
        reply(200, { ok: true, ids: Object.keys(map) });
        return true;
      }
      return true;
    }
    if (p === "/api/term" && method === "GET") {
      reply(200, { sessions: [...sessions.values()].map(info) });
      return true;
    }
    if (p === "/api/term" && method === "POST") {
      reply(200, { session: info(start(b)) });
      return true;
    }
    const sess = p.match(/^\/api\/term\/([\w-]+)$/);
    // (A tab renamed: the session's title, which a chat names it by too.)
    if (sess && method === "PATCH") {
      const s = sessions.get(sess[1]);
      if (!s) throw new Bad("That terminal is gone.");
      const title =
        typeof b?.title === "string"
          ? b.title
              .replace(/[\u0000-\u001f]+/g, " ")
              .trim()
              .slice(0, 60)
          : "";
      if (!title) throw new Bad("Give the terminal a name.");
      s.title = title;
      reply(200, { session: info(s) });
      return true;
    }
    if (sess && method === "DELETE") {
      const s = sessions.get(sess[1]);
      if (!s) throw new Bad("That terminal is gone.");
      kill(s);
      reply(200, { ok: true });
      return true;
    }
    return false;
  } catch (e) {
    if (e instanceof Bad) {
      reply(400, { error: e.message });
      return true;
    }
    throw e;
  }
}
