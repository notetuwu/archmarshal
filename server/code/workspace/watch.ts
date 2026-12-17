// Watching the folder for the pages that have it open: what changed, told as server-sent events, and git asked
// again when that could change what it says.
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import type { WatchEvent } from "../../../shared/code";
import { HEAVY, TEMP, isDir, slashes, fold } from "./common";
import { git, repos, snaps, gitSnap, forgetIgnores } from "./git";

// ---- Watching ----------------------------------------------------------------------------------------------------------

/** One watched folder, for all the pages that have it open. `pending`: paths that changed and aren't told yet (true:
 *  something came, went or was renamed there, not just written). `known`: what's been seen to exist (true: a folder),
 *  which tells a new file from one that was replaced, and a removed folder from a removed file. */
interface Watch {
  root: string;
  fsw: fs.FSWatcher;
  above?: fs.FSWatcher;
  pages: Set<http.ServerResponse>;
  pending: Map<string, boolean>;
  timer?: NodeJS.Timeout;
  known: Map<string, boolean>;
  gitTimer?: NodeJS.Timeout;
  gitSure: boolean;
  gitSig: string;
}
export const watches = new Map<string, Watch>();

export function know(w: Watch, rel: string, dir: boolean) {
  if (w.known.size > 100_000) w.known.clear();
  w.known.set(fold(rel), dir);
}
function tell(w: Watch, ev: WatchEvent) {
  for (const res of w.pages) {
    try {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    } catch {
      w.pages.delete(res);
    }
  }
}

/** Asks git again, a moment after the last change, and says so when its state differs (`sure`: .git itself changed,
 *  a commit or a checkout, so it's said either way). */
function gitSoon(w: Watch, sure: boolean) {
  w.gitSure ||= sure;
  if (w.gitTimer) return;
  w.gitTimer = setTimeout(async () => {
    w.gitTimer = undefined;
    const say = w.gitSure;
    w.gitSure = false;
    snaps.delete(fold(w.root));
    const sig = JSON.stringify((await gitSnap(w.root)).state);
    if ((say || sig !== w.gitSig) && watches.get(fold(w.root)) === w) tell(w, { type: "git" });
    w.gitSig = sig;
  }, 200);
}

/** Something happened at `file` (as fs.watch names it, relative to the folder). */
function noticed(w: Watch, type: string, file: string | null) {
  if (!file) return;
  const rel = slashes(file),
    parts = rel.split("/");
  if (TEMP.test(rel)) return;
  if (parts[0] === ".git" && parts.length > 1) {
    // (Objects come and go with everything git does; a lock is a write that isn't done.)
    if (parts[1] !== "objects" && !rel.endsWith(".lock")) gitSoon(w, true);
    return;
  }
  const heavy = parts.findIndex((s) => HEAVY.has(s));
  if (heavy >= 0 && heavy < parts.length - 1) return;
  w.pending.set(rel, w.pending.get(rel) || type === "rename");
  w.timer ||= setTimeout(() => {
    w.timer = undefined;
    void flush(w);
  }, 80);
}

/** Tells the pages what changed since the last time: per path, whether it's there now says what happened. */
async function flush(w: Watch) {
  const batch = [...w.pending];
  w.pending.clear();
  const stats = await Promise.all(
    batch.map(([rel]) =>
      fs.promises.stat(path.join(w.root, rel)).catch(() => fs.promises.lstat(path.join(w.root, rel)).catch(() => null)),
    ),
  );
  if (watches.get(fold(w.root)) !== w) return;
  batch.forEach(([rel, moved], i) => {
    const st = stats[i],
      k = fold(rel);
    if (rel === ".git") repos.delete(fold(w.root));
    if (rel === ".gitignore" || rel.endsWith("/.gitignore")) forgetIgnores(w.root);
    if (st) {
      const dir = st.isDirectory(),
        kind = moved && !w.known.has(k) ? "add" : "change";
      know(w, rel, dir);
      if (dir && kind === "change") return; // (what changed in a folder is told by its entries)
      tell(w, { type: "change", path: rel, kind, dir });
    } else {
      const dir = w.known.get(k) ?? false;
      w.known.delete(k);
      if (dir) for (const other of w.known.keys()) if (other.startsWith(k + "/")) w.known.delete(other);
      tell(w, { type: "change", path: rel, kind: "remove", dir });
    }
  });
  gitSoon(w, false);
}

function unwatch(w: Watch) {
  if (watches.get(fold(w.root)) === w) watches.delete(fold(w.root));
  clearTimeout(w.timer);
  clearTimeout(w.gitTimer);
  try {
    w.fsw.close();
  } catch {
    /* closed */
  }
  try {
    w.above?.close();
  } catch {
    /* closed */
  }
  for (const res of w.pages) {
    try {
      res.end();
    } catch {
      /* gone */
    }
  }
  w.pages.clear();
  snaps.delete(fold(w.root));
}

/** The watcher of a folder: the one there is, or a new one. */
function watchOf(root: string): Watch {
  const k = fold(root),
    had = watches.get(k);
  if (had) return had;
  const w: Watch = {
    root,
    fsw: fs.watch(root, { recursive: true }),
    pages: new Set(),
    pending: new Map(),
    known: new Map(),
    gitSure: false,
    gitSig: "",
  };
  w.fsw.on("change", (type, file) => noticed(w, type, typeof file === "string" ? file : (file?.toString() ?? null)));
  w.fsw.on("error", () => unwatch(w)); // the folder went away
  watches.set(k, w);
  snaps.delete(k);
  void gitSnap(root).then(async (s) => {
    w.gitSig ||= JSON.stringify(s.state);
    // A folder inside a repository: its .git lies above it, so commits are seen by watching that one too.
    if (!s.state.repo || !s.prefix || watches.get(k) !== w) return;
    const top = (await git(root, ["rev-parse", "--absolute-git-dir"], "", 5000)).out.trim();
    if (!top || !isDir(top) || watches.get(k) !== w) return;
    try {
      w.above = fs.watch(top, (_type, file) => {
        const name = String(file || "");
        if (name && !name.endsWith(".lock")) gitSoon(w, true);
      });
      w.above.on("error", () => {
        /* it went away */
      });
    } catch {
      /* can't be watched */
    }
  });
  return w;
}

/** GET /api/code/watch: {type:"ready"}, then each change as it happens. */
export function watchEvents(root: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const w = watchOf(root);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(`data: ${JSON.stringify({ type: "ready" } satisfies WatchEvent)}\n\n`);
  w.pages.add(res);
  const beat = setInterval(() => {
    try {
      res.write(": beat\n\n");
    } catch {
      /* gone */
    }
  }, 20_000);
  req.on("close", () => {
    clearInterval(beat);
    w.pages.delete(res);
    if (!w.pages.size) unwatch(w);
  });
}
