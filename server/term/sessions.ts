// The running sessions: each a real shell (or ssh) in a pseudo-terminal, its last output kept, its readers told.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { spawn, type IPty } from "@lydell/node-pty";
import type { WebSocket } from "ws";
import type { TermInfo } from "../../shared/term";
import { readSaved } from "./saved";
import { Bad, clamp, shells, sshExe } from "./shells";

/** How much of a session's output is kept, to replay to a page that attaches late. */
const KEEP = 512_000;
/** How many sessions may run at once (each is a real shell on the person's computer). */
const MOST = 32;

export interface Session {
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
  /** Who else reads its output as it comes (a chat's command, server/own/terminals/); null when it ended. */
  taps: Set<(text: string | null) => void>;
  /** The chat that last ran a command in it (termUse). */
  chat?: { id: string; title: string; busy: boolean };
}
export const sessions = new Map<string, Session>();

export const info = (s: Session): TermInfo => ({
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

export function start(b: any): Session {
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

export function kill(s: Session) {
  sessions.delete(s.id);
  try {
    s.pty.kill();
  } catch {
    /* already gone */
  }
  for (const c of s.clients) if (c.readyState === c.OPEN) c.send(JSON.stringify({ t: "gone" }));
}
