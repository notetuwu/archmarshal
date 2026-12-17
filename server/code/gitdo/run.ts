// Running git for the Source control tab: the folder a request is about, its files checked to stay inside it, and
// git itself, hidden and never asking. Also which repositories have a doing under way (one at a time).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type Reply = (status: number, body: unknown) => void;
export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "",
  ) {
    super(message);
  }
}

export const WIN = process.platform === "win32";
export const lstat = (p: string) => {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
};
const slashes = (p: string) => p.split(path.sep).join("/");
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** The folder a request is about: an absolute path to one that exists. */
export function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  let dir = false;
  try {
    dir = fs.statSync(root).isDirectory();
  } catch {
    /* not there */
  }
  if (!dir) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

/** A file in the folder: where it is on disk, and as the page names it (relative, forward slashes). Refused: "..", a
 *  path that ends up outside, anything in .git, and a path that leaves the folder through a link or junction. The
 *  last part may itself be a link or be gone, so it's the folder it lies in that must really be inside. */
export function at(root: string, raw: unknown): { full: string; rel: string } {
  const out = () => new Bad(400, "That path is outside the folder.");
  if (typeof raw !== "string" || !raw || raw.includes("\0")) throw new Bad(400, "Say which file.");
  if (raw.split(/[\\/]+/).includes("..")) throw out();
  const full = path.resolve(root, raw.replace(/[\\/]+$/, ""));
  if (!within(root, full)) throw out();
  const rel = slashes(path.relative(root, full));
  if (!rel) throw new Bad(400, "Say which file in the folder.");
  if (rel.split("/").some((s) => s.toLowerCase() === ".git")) throw new Bad(400, "That's git's own folder.");
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  let probe = path.dirname(full);
  for (;;) {
    if (lstat(probe)) {
      let there: string;
      try {
        there = fs.realpathSync(probe);
      } catch {
        throw out();
      } // a link to nowhere
      if (!within(real, there)) throw out();
      break;
    }
    const up = path.dirname(probe);
    if (up === probe || !within(root, up)) break;
    probe = up;
  }
  return { full, rel };
}

export interface Ran {
  ok: boolean;
  out: string;
  err: string;
  missing?: boolean;
  late?: boolean;
}
/** Whether the person has their own way of running ssh (then theirs is used as it is). */
let sshOwn: boolean | null = null;

/** Runs git in the folder, hidden, and gives what it printed and what it complained of. Paths are taken as they are
 *  written (a "*" or "[" in a name is that character), git never stops to ask for anything (a password it needs makes
 *  it fail, and that is said), and reading takes none of git's optional locks. */
export function git(
  root: string,
  args: string[],
  o: { input?: string; timeout?: number; read?: boolean; net?: boolean; loose?: boolean } = {},
): Promise<Ran> {
  return new Promise((done) => {
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let size = 0;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_EDITOR: "true",
      GIT_MERGE_AUTOEDIT: "no",
      GCM_INTERACTIVE: "never",
      LC_ALL: "C",
      LANG: "C",
    };
    // (ssh would ask for a passphrase or a new host's key on a terminal nobody sees: it fails instead.)
    if (o.net && !sshOwn && !env.GIT_SSH_COMMAND && !env.GIT_SSH) env.GIT_SSH_COMMAND = "ssh -o BatchMode=yes";
    // (`loose`: without literal paths, which stash needs: with them it leaves new files behind after stashing them.)
    const child = spawn(
      "git",
      [
        ...(o.read ? ["--no-optional-locks"] : []),
        ...(o.loose ? [] : ["--literal-pathspecs"]),
        "-C",
        root,
        "-c",
        "core.quotepath=off",
        ...(o.net ? ["-c", "credential.interactive=never"] : []),
        ...args,
      ],
      { windowsHide: true, timeout: o.timeout ?? 20_000, stdio: ["pipe", "pipe", "pipe"], env },
    );
    child.on("error", (e: any) =>
      done({ ok: false, out: "", err: String(e?.message || e), missing: e?.code === "ENOENT" }),
    );
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size < 24e6) out.push(c);
    });
    child.stderr.on("data", (c: Buffer) => {
      size += c.length;
      if (size < 24e6) err.push(c);
    });
    child.on("close", (code, signal) =>
      done({
        ok: code === 0,
        late: !!signal && code === null,
        out: Buffer.concat(out).toString("utf8"),
        err: Buffer.concat(err).toString("utf8"),
      }),
    );
    child.stdin.on("error", () => {
      /* it ended before reading */
    });
    child.stdin.end(o.input ?? "");
  });
}

export const NET = 120_000;
export async function sshIsOwn(root: string) {
  if (sshOwn === null)
    sshOwn = !!(await git(root, ["config", "--get", "core.sshCommand"], { timeout: 5000, read: true })).out.trim();
}
/** One doing at a time in a repository: a second click while one runs is told so, not run beside it. */
export const busy = new Set<string>();
