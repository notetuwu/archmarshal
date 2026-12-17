// Projects: a folder with several chats that work at the same time (shared/projects.ts). Each project is one file in
// data/projects/. A chat of a project works in the project's folder itself, or in a git worktree of its own (a copy
// on a branch of its own, in data/worktrees/<project>/<chat>), whose work is later merged back or thrown away.
//
//   GET    /api/projects                   every project with its chats, as the left bar lists them
//   GET    /api/projects/:id               one, with what it keeps
//   POST   /api/projects {folder, name?, fromChat?}      PATCH /api/projects/:id {name?, defaults?, instructions?, folders?, hide?, office?}
//   DELETE /api/projects/:id               (its chats stay; worktrees are left as they are)
//   POST   /api/projects/:id/chats {model?, allow?, place?, title?, text?}   a new chat; with `text` its first turn starts
//   GET    /api/projects/:id/chats/:chatId/diff          what a worktree chat changed since it started
//   POST   /api/projects/:id/chats/:chatId/merge         its work into the project's folder; the worktree goes
//   POST   /api/projects/:id/chats/:chatId/discard       the worktree and its work go
//   GET    /api/projects/:id/view   PUT (ProjectLayout)  how the person left the project's page
//   /api/projects/:id/tests…                             the project's tests (code/tests.ts, shared/tests.ts)
//   POST   /api/projects/:id/office/suggest {model}      rooms for its office, as a model would divide it (office.ts)
//
// Git is only ever run in the project's folder and in data/worktrees, and nothing outside those is changed.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { DATA, deleteChat, newChat, readChat, readSettings, writeChat } from "./store";
import { runStates, startRun } from "./runs";
import { usedFolder } from "./code/workspace";
import { handleTests, testsOf } from "./code/tests";
import { suggestRooms } from "./office";
import { officeOf } from "../shared/office";
import type { ChatPlace, ChatRun, Project, ProjectLayout, ProjectSummary } from "../shared/projects";
import type { CodeAllow } from "../shared/code";
import type { Chat } from "../shared/types";

type Reply = (status: number, body: unknown) => void;
type Mark = "M" | "A" | "D";

const DIR = path.join(DATA, "projects"),
  TREES = path.join(DATA, "worktrees"),
  VIEWS = path.join(DATA, "project-views");
const ALLOWS: CodeAllow[] = ["ask", "edits", "all", "plan"];
/** A diff's text is cut here (the list of files is always whole). */
const MAX_PATCH = 400_000;
/** What git commits as when the person hasn't told git who they are. */
const NEUTRAL = ["-c", "user.name=Archmarshal", "-c", "user.email=archmarshal@localhost"];

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public more: object = {},
  ) {
    super(message);
  }
}

const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r !== "" && r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r);
};
const short = (chatId: string) => chatId.replace(/[^\w]/g, "").slice(0, 8);

// ---- The store ---------------------------------------------------------------------------------------------------------

const fileOf = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(DIR, `${id}.json`) : null);

export function readProject(id: string): Project | null {
  const f = fileOf(String(id));
  try {
    const p = f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
    return p && typeof p.folder === "string" && Array.isArray(p.chats) ? p : null;
  } catch {
    return null;
  }
}
function writeProject(p: Project) {
  const f = fileOf(p.id);
  if (!f) return;
  fs.mkdirSync(DIR, { recursive: true });
  // (Written beside it, then put in its place: two chats starting at once never leave half a file.)
  const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(p, null, 2));
  fs.renameSync(tmp, f);
}
function allProjects(): Project[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(DIR);
  } catch {
    /* none yet */
  }
  return names
    .filter((n) => n.endsWith(".json"))
    .flatMap((n) => {
      const p = readProject(n.slice(0, -5));
      return p ? [p] : [];
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}
function need(id: string): Project {
  const p = readProject(id);
  if (!p) throw new Bad(404, "That project isn't there (anymore).");
  return p;
}

/** A project as the left bar lists it: its chats that still exist, each with where it works and what it's doing. */
function summary(p: Project, runs = new Map(runStates().map((r) => [r.chatId, r]))): ProjectSummary {
  const chats = p.chats.flatMap((id): ProjectSummary["chats"] => {
    const c = readChat(id);
    if (!c || c.project !== p.id) return [];
    const run: ChatRun = runs.get(id) ?? {
      chatId: id,
      state: "idle",
      since: c.updatedAt,
      ...(c.startedBy ? { startedBy: c.startedBy } : {}),
    };
    const model = run.model ?? [...c.messages].reverse().find((m) => m.model)?.model;
    const last = lastOf(c),
      helpers = helpersOf(c);
    return [
      {
        id,
        title: c.title,
        updatedAt: c.updatedAt,
        ...(model ? { model } : {}),
        place: c.place ?? { kind: "folder", path: p.folder },
        run,
        ...(c.startedBy ? { startedBy: c.startedBy } : {}),
        color: c.color ?? 0,
        ...(last ? { last } : {}),
        ...(helpers.length ? { helpers } : {}),
      },
    ];
  });
  return {
    id: p.id,
    name: p.name,
    folder: p.folder,
    updatedAt: p.updatedAt,
    ...(p.folders?.length ? { folders: p.folders } : {}),
    chats,
  };
}

/** The helpers (Claude's subagents, the Task tool's steps) a chat's answers of the last two weeks had, the latest last. */
function helpersOf(c: Chat): NonNullable<ProjectSummary["chats"][number]["helpers"]> {
  const since = Date.now() - 14 * 24 * 3600_000,
    out: NonNullable<ProjectSummary["chats"][number]["helpers"]> = [];
  for (const m of c.messages) {
    const at = m.at || c.updatedAt;
    if (m.role !== "assistant" || at < since) continue;
    for (const x of m.parts || [])
      if (
        x.type === "code" &&
        x.kind === "agent" &&
        (x.tool === "Task" || x.tool === "Agent") &&
        x.status !== "asking" &&
        x.status !== "denied"
      )
        out.push({ id: x.id, name: (x.name || x.label).slice(0, 100), at });
  }
  return out.slice(-12);
}

/** The last thing said in a chat, as one line: its last paragraph that isn't code, without the marks of markdown. */
function lastOf(c: Chat): ProjectSummary["chats"][number]["last"] {
  for (let i = c.messages.length - 1; i >= 0; i--) {
    const m = c.messages[i];
    const raw = m.text || (m.parts || []).flatMap((x) => (x.type === "text" ? [x.text] : [])).join("\n\n");
    const text =
      raw
        .replace(/```[\s\S]*?(```|$)/g, " ")
        .split(/\n\s*\n/)
        .map((x) =>
          x
            .replace(/[#>*_`|]+/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter(Boolean)
        .pop() || "";
    if (!text && !m.cut) continue;
    return {
      text: text.slice(0, 240),
      from: m.from ? "chat" : m.role,
      at: m.at || c.updatedAt,
      ...(m.cut ? { cut: true } : {}),
    };
  }
  return undefined;
}

/** The colour of a project's next chat: the first of the eight no chat of it has (all taken: the one used least). */
function nextColor(p: Project): number {
  const used = new Array(8).fill(0);
  for (const id of p.chats) {
    const c = readChat(id);
    if (c && typeof c.color === "number") used[((c.color % 8) + 8) % 8]++;
  }
  return used.indexOf(Math.min(...used));
}

// ---- How the person left the project's page (ProjectLayout) --------------------------------------------------------------
// Kept beside the project, in a file of its own: saved often, it never races a chat being added to the project's own file.

const viewFile = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(VIEWS, `${id}.json`) : null);
function readLayout(id: string): ProjectLayout {
  const f = viewFile(id);
  try {
    const v = f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
/** Whether a value written as JSON stays under `max` characters. */
const fits = (v: unknown, max: number) => {
  try {
    return (JSON.stringify(v) ?? "").length <= max;
  } catch {
    return false;
  }
};
const width = (v: unknown) =>
  Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) < 10_000 ? Math.round(Number(v)) : undefined;
function writeLayout(p: Project, b: any): ProjectLayout {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new Bad(400, "Say how the project's page was left.");
  const was = readLayout(p.id),
    now: ProjectLayout = { ...was };
  if (b.tiles !== undefined) {
    if (!fits(b.tiles, 40_000)) throw new Bad(400, "That layout is too big.");
    now.tiles = b.tiles;
  }
  if (b.front !== undefined) {
    if (typeof b.front !== "string" || b.front.length > 80) throw new Bad(400, "Which tab was in front: its key.");
    now.front = b.front;
  }
  // (Every chat's time is the later of the two: two pages of the same project don't take each other's back.)
  if (b.opened !== undefined || was.opened) {
    const chats = new Set(p.chats),
      opened: Record<string, number> = {};
    for (const src of [was.opened, b.opened]) {
      if (!src || typeof src !== "object") continue;
      for (const [id, at] of Object.entries(src)) {
        const t = Number(at);
        if (chats.has(id) && Number.isFinite(t) && t > 0) opened[id] = Math.max(t, opened[id] || 0);
      }
    }
    now.opened = opened;
  }
  if (b.files !== undefined) {
    if (!Array.isArray(b.files)) throw new Bad(400, "The files opened last are a list.");
    now.files = b.files
      .filter(
        (f: any) =>
          typeof f?.path === "string" &&
          f.path &&
          f.path.length <= 500 &&
          !f.path.includes("\0") &&
          Number.isFinite(Number(f.at)),
      )
      .slice(0, 20)
      .map((f: any) => ({ path: f.path, at: Number(f.at) }));
  }
  if (b.code !== undefined) {
    const c = b.code && typeof b.code === "object" ? b.code : {};
    if (c.panes !== undefined && !fits(c.panes, 40_000)) throw new Bad(400, "That layout is too big.");
    const sideW = width(c.sideW),
      chatW = width(c.chatW);
    now.code = {
      ...(c.panes !== undefined ? { panes: c.panes } : was.code?.panes !== undefined ? { panes: was.code.panes } : {}),
      ...(sideW ? { sideW } : {}),
      ...(chatW ? { chatW } : {}),
    };
  }
  if (b.left !== undefined && Number.isFinite(Number(b.left))) now.left = Number(b.left);
  now.at = Date.now();
  const f = viewFile(p.id);
  if (f) {
    fs.mkdirSync(VIEWS, { recursive: true });
    const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(now));
    fs.renameSync(tmp, f);
  }
  return now;
}

// ---- Git ---------------------------------------------------------------------------------------------------------------

/** Runs git in a folder, hidden, never asking anything (no editor, no password question). */
export function git(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
  timeout = 60_000,
): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((done) => {
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let size = 0;
    const child = spawn("git", ["-C", cwd, "-c", "core.quotepath=off", ...args], {
      windowsHide: true,
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_MERGE_AUTOEDIT: "no", GIT_EDITOR: "true", ...env },
    });
    child.on("error", (e: any) =>
      done({
        ok: false,
        out: "",
        err: e?.code === "ENOENT" ? "Git isn't installed on this computer." : String(e?.message || e),
      }),
    );
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size < 64e6) out.push(c);
    });
    child.stderr.on("data", (c: Buffer) => {
      if (err.length < 200) err.push(c);
    });
    child.on("close", (code) =>
      done({
        ok: code === 0,
        out: Buffer.concat(out).toString("utf8"),
        err: Buffer.concat(err).toString("utf8").trim(),
      }),
    );
  });
}
/** Git's own words for what went wrong, without its hints. */
const said = (r: { err: string; out: string }) =>
  (r.err || r.out)
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("hint:"))
    .slice(0, 4)
    .join(" ")
    .replace(/^(fatal|error): /, "")
    .slice(0, 400);

/** Who a commit made here is by: the person, as git knows them; a neutral name only when git knows nobody. */
export async function who(cwd: string): Promise<string[]> {
  const [name, email] = await Promise.all([git(cwd, ["config", "user.name"]), git(cwd, ["config", "user.email"])]);
  return name.out.trim() && email.out.trim() ? [] : NEUTRAL;
}

/** The paths git says are changed or new in a folder's working copy (from the repository's top). */
async function dirty(cwd: string): Promise<string[]> {
  const r = await git(cwd, ["status", "--porcelain=v1", "-z", "-uall"]);
  const parts = r.out.split("\0"),
    list: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    list.push(e.slice(3));
    if (e[0] === "R" || e[0] === "C") {
      const from = parts[++i];
      if (from) list.push(from);
    }
  }
  return list;
}

/** Which of `files` a chat's branch can't merge beside the edits the folder has in them, uncommitted: each merged three
 *  ways in memory (as committed, as edited in the folder, as the branch has it), line endings made alike. A file made,
 *  removed or binary on any side counts as clashing. Nothing in the folder is touched. */
async function clashing(folder: string, branch: string, files: string[]): Promise<string[]> {
  const top = (await git(folder, ["rev-parse", "--show-toplevel"])).out.trim() || folder;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "am-merge-check-"));
  const lf = (s: string) => s.replace(/\r\n/g, "\n");
  const out: string[] = [];
  try {
    for (const [i, f] of files.entries()) {
      const [base, theirs] = await Promise.all([
        git(folder, ["show", `HEAD:${f}`]),
        git(folder, ["show", `${branch}:${f}`]),
      ]);
      const here = path.join(top, f);
      if (!base.ok || !theirs.ok || !fs.existsSync(here)) {
        out.push(f);
        continue;
      }
      const ours = fs.readFileSync(here, "utf8");
      if ([ours, base.out, theirs.out].some((s) => s.includes("\0"))) {
        out.push(f);
        continue;
      }
      const [o, b, t] = ["ours", "base", "theirs"].map((n) => path.join(tmp, `${i}-${n}`));
      fs.writeFileSync(o, lf(ours));
      fs.writeFileSync(b, lf(base.out));
      fs.writeFileSync(t, lf(theirs.out));
      // (merge-file answers with how many places clash: 0, and it went through.)
      if (!(await git(folder, ["merge-file", "-p", "--quiet", o, b, t])).ok) out.push(f);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return out;
}

// ---- Worktrees ---------------------------------------------------------------------------------------------------------

/** Where a chat's worktree is (its top), and its branch. Always inside data/worktrees. */
function treeOf(p: Project, chatId: string): { top: string; branch: string; index: string } {
  const s = short(chatId),
    top = path.join(TREES, p.id, s);
  if (s.length < 6 || !within(TREES, top)) throw new Bad(400, "That chat has no worktree.");
  return { top, branch: `archmarshal/${s}`, index: path.join(TREES, p.id, `.${s}.index`) };
}

/** A worktree for a chat: the project's repository as it was last committed, on a branch of the chat's own. */
async function addTree(p: Project, chatId: string): Promise<{ place: ChatPlace; note?: string }> {
  if (!isDir(p.folder)) throw new Bad(400, "The project's folder isn't there anymore.");
  const prefix = await git(p.folder, ["rev-parse", "--show-prefix"]);
  if (!prefix.ok)
    throw new Bad(
      400,
      /not a git repository/i.test(prefix.err)
        ? "The project's folder isn't a git repository, so a chat can't get a copy of its own. Start it in the folder itself, or run “git init” there and commit first."
        : prefix.err || "Git couldn't be asked about the project's folder.",
    );
  const base = (await git(p.folder, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])).out.trim();
  if (!base)
    throw new Bad(
      400,
      "Nothing is committed in the project's folder yet, so there's nothing a copy could start from. Commit first.",
    );
  const t = treeOf(p, chatId);
  if (fs.existsSync(t.top)) throw new Bad(409, "That chat already has a worktree.");
  fs.mkdirSync(path.dirname(t.top), { recursive: true });
  const r = await git(p.folder, ["worktree", "add", "-b", t.branch, t.top, "HEAD"], {}, 180_000);
  if (!r.ok) throw new Bad(400, `The copy couldn't be made: ${said(r)}`);
  const changed = (await dirty(p.folder)).length;
  return {
    place: { kind: "worktree", path: path.join(t.top, prefix.out.trim()), branch: t.branch, base },
    ...(changed
      ? {
          note: `The copy starts from the last commit: ${changed === 1 ? "one change" : `${changed} changes`} in the project's folder that ${changed === 1 ? "isn't" : "aren't"} committed ${changed === 1 ? "isn't" : "aren't"} in it.`,
        }
      : {}),
  };
}

/** A chat of the project that works in a worktree which is still there. */
function treeChat(
  p: Project,
  chatId: string,
): { chat: Chat; place: ChatPlace & { branch: string; base: string }; top: string; index: string } {
  const chat = p.chats.includes(chatId) ? readChat(chatId) : null;
  if (!chat || chat.project !== p.id) throw new Bad(404, "That chat isn't in this project.");
  const place = chat.place;
  if (place?.kind !== "worktree" || !place.branch || !place.base)
    throw new Bad(400, "That chat works in the project's folder itself: there's nothing to compare or merge.");
  if (place.ended)
    throw new Bad(
      400,
      place.ended === "merged" ? "That chat's work is already merged." : "That chat's work was thrown away.",
    );
  const t = treeOf(p, chatId);
  if (place.branch !== t.branch || !within(t.top, path.join(place.path, "x")))
    throw new Bad(400, "That chat's worktree isn't one of Archmarshal's.");
  return { chat, place: place as ChatPlace & { branch: string; base: string }, top: t.top, index: t.index };
}
function busy(chatId: string) {
  const run = runStates().find((r) => r.chatId === chatId);
  if (run && (run.state === "working" || run.state === "waiting"))
    throw new Bad(409, "That chat is still at work. Wait until it's done, or stop it.");
}

/** What a worktree chat changed against where it started, committed or not. Looked at through an index of its own,
 *  so whatever the chat itself has staged stays as it is. */
async function diff(p: Project, chatId: string) {
  const t = treeChat(p, chatId);
  if (!isDir(t.top)) throw new Bad(400, "That chat's worktree isn't there anymore.");
  const env = { GIT_INDEX_FILE: t.index };
  if (!fs.existsSync(t.index)) await git(t.top, ["read-tree", "HEAD"], env);
  const add = await git(t.top, ["add", "-A"], env, 180_000);
  if (!add.ok) throw new Bad(500, `The changes couldn't be read: ${said(add)}`);
  const [stat, names, patch] = await Promise.all([
    git(t.top, ["diff", "--cached", "--no-renames", "--numstat", "-z", t.place.base], env),
    git(t.top, ["diff", "--cached", "--no-renames", "--name-status", "-z", t.place.base], env),
    git(t.top, ["diff", "--cached", "--no-renames", t.place.base], env),
  ]);
  const marks = new Map<string, Mark>(),
    parts = names.out.split("\0");
  for (let i = 0; i + 1 < parts.length; i += 2)
    marks.set(parts[i + 1], parts[i][0] === "A" ? "A" : parts[i][0] === "D" ? "D" : "M");
  const files = stat.out
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [added, removed, ...rest] = line.split("\t"),
        file = rest.join("\t");
      return {
        path: file,
        git: marks.get(file) ?? ("M" as Mark),
        added: Number(added) || 0,
        removed: Number(removed) || 0,
      };
    });
  const more = patch.out.length > MAX_PATCH;
  return {
    files,
    patch: more ? patch.out.slice(0, patch.out.lastIndexOf("\n", MAX_PATCH) + 1) : patch.out,
    ...(more ? { more } : {}),
  };
}

/** Takes a chat's worktree and branch away, and lets the chat go on in the project's folder. */
async function endTree(p: Project, t: ReturnType<typeof treeChat>, how: "merged" | "discarded") {
  // The chat is told first, and at once: when the project is this very app, the merge has just changed the server's own
  // files, and the server is about to be started again under this call (while developing). What's left after that is
  // tidying, which a later start can't get wrong.
  const chat = readChat(t.chat.id) ?? t.chat;
  chat.place = { ...t.place, ended: how };
  // (The harness's session belongs to the folder that's gone: the chat starts a new one in the project's folder. A
  // loop's own way of working ends with its copy.)
  if (chat.code) chat.code = { folder: p.folder, allow: chat.code.allow === "loop" ? "edits" : chat.code.allow };
  writeChat(chat);
  const gone = await git(p.folder, ["worktree", "remove", "--force", t.top]);
  if (!gone.ok && fs.existsSync(t.top) && within(TREES, t.top)) {
    // (A file in it is held by another program, or git has lost track of it: the folder goes, then git is told.)
    try {
      fs.rmSync(t.top, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* what's held stays; git forgets it all the same */
    }
  }
  await git(p.folder, ["worktree", "prune"]);
  await git(p.folder, ["branch", "-D", t.place.branch]);
  fs.rmSync(t.index, { force: true });
  try {
    fs.rmdirSync(path.dirname(t.top));
  } catch {
    /* other chats' worktrees are in it */
  }
}

/** A chat's work goes into the project's folder: committed on its branch, then merged into the folder's branch. */
async function merge(p: Project, chatId: string) {
  const t = treeChat(p, chatId);
  busy(chatId);
  if (!isDir(t.top)) throw new Bad(400, "That chat's worktree isn't there anymore. Discard it.");
  if (!isDir(p.folder)) throw new Bad(400, "The project's folder isn't there anymore.");
  const gitDir = (await git(p.folder, ["rev-parse", "--absolute-git-dir"])).out.trim();
  if (
    gitDir &&
    ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD"].some((n) => fs.existsSync(path.join(gitDir, n)))
  )
    throw new Bad(409, "The project's folder is in the middle of a merge or rebase of its own. Finish that first.", {
      conflicts: [],
    });

  // What the chat left uncommitted is committed on its branch (signing is left out: nobody is there to unlock a key).
  const id = await who(p.folder),
    title = t.chat.title.replace(/\s+/g, " ").trim().slice(0, 80) || "New chat";
  const staged = await git(t.top, ["add", "-A"], {}, 180_000);
  if (!staged.ok) throw new Bad(500, `The chat's changes couldn't be committed: ${said(staged)}`);
  if (!(await git(t.top, ["diff", "--cached", "--quiet"])).ok) {
    const c = await git(
      t.top,
      [...id, "-c", "commit.gpgsign=false", "commit", "-q", "-m", `Work of chat “${title}”`],
      {},
      180_000,
    );
    if (!c.ok) throw new Bad(500, `The chat's changes couldn't be committed: ${said(c)}`);
  }
  const merged = (await git(p.folder, ["diff", "--name-only", "-z", `HEAD...${t.place.branch}`])).out
    .split("\0")
    .filter(Boolean);
  if (merged.length) {
    // Files the chat changed that also have edits in the folder that aren't committed (another chat's work, say): merged
    // all the same when the two touch different lines, the folder's edits put back on top of the merge (--autostash).
    // Only lines changed on both sides stop it, before anything is touched.
    const mine = new Set((await dirty(p.folder)).map(fold)),
      both = merged.filter((f) => mine.has(fold(f)));
    if (both.length) {
      const clash = await clashing(p.folder, t.place.branch, both);
      if (clash.length)
        throw new Bad(
          409,
          `The chat changed the same lines as edits in the project's folder that aren't committed (${clash.length === 1 ? "one file" : `${clash.length} files`}). Commit or undo those edits first, or ask the chat to make its changes again on top of them. Nothing was merged.`,
          { conflicts: clash },
        );
    }
    const m = await git(
      p.folder,
      [
        ...id,
        "-c",
        "commit.gpgsign=false",
        "merge",
        "--no-ff",
        "--no-edit",
        ...(both.length ? ["--autostash"] : []),
        "-m",
        `Merge work of chat “${title}”`,
        t.place.branch,
      ],
      {},
      180_000,
    );
    if (!m.ok) {
      const conflicts = (await git(p.folder, ["diff", "--name-only", "--diff-filter=U", "-z"])).out
        .split("\0")
        .filter(Boolean);
      // (An aborted merge puts the folder's own edits back too, when they were set aside for it.)
      if (gitDir && fs.existsSync(path.join(gitDir, "MERGE_HEAD"))) await git(p.folder, ["merge", "--abort"]);
      throw new Bad(
        409,
        conflicts.length
          ? `The chat's work and the project's folder changed the same lines (${conflicts.length === 1 ? "one file" : `${conflicts.length} files`}). Nothing was merged.`
          : `It couldn't be merged: ${said(m)}`,
        { conflicts },
      );
    }
    // (Checked above, so it shouldn't: the folder's edits not going back cleanly leaves them safe in git's stash.)
    if (/autostash resulted in conflicts/i.test(`${m.out}\n${m.err}`))
      throw new Bad(
        409,
        "The chat's work was merged, but the edits that weren't committed in the project's folder didn't go back on top cleanly: they're kept in git's stash (git stash list), and the files show where they clash.",
        { conflicts: both },
      );
  }
  await endTree(p, t, "merged");
  return { ok: true, merged };
}

/** A chat's work is thrown away: its worktree and branch go. */
async function discard(p: Project, chatId: string) {
  const t = treeChat(p, chatId);
  busy(chatId);
  await endTree(p, t, "discarded");
  return { ok: true };
}

/** A chat deleted for good, with everything it left: its copy (worktree and branch, its work thrown away), its place in
 *  its project, Keep going's pictures and notes, and its browser's profile. Refused while it works. */
export async function deleteChatFully(chatId: string) {
  busy(chatId);
  const chat = readChat(chatId);
  const p = chat?.project ? readProject(chat.project) : null;
  if (p) {
    if (chat?.place?.kind === "worktree" && !chat.place.ended) {
      try {
        await endTree(p, treeChat(p, chatId), "discarded");
      } catch {
        /* its copy is gone already */
      }
    }
  }
  // (The chat goes before its project lets go of it: else, for a moment, it would be listed among the chats of no project.)
  deleteChat(chatId);
  const now = p && readProject(p.id);
  if (now) {
    now.chats = now.chats.filter((id) => id !== chatId);
    writeProject(now);
  }
  const safe = chatId.replace(/[^\w-]/g, "_");
  for (const dir of [path.join(DATA, "loops", safe), path.join(DATA, "code", "browser", safe)]) {
    // (A browser that still runs holds its profile: what's left goes when the server next starts, see browser.ts.)
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* held */
    }
  }
}

// ---- Chats of a project ------------------------------------------------------------------------------------------------

async function addChat(
  projectId: string,
  o: { model?: string; allow?: CodeAllow; place?: "folder" | "worktree"; title?: string; startedBy?: string },
): Promise<{ chatId: string; note?: string }> {
  let p = need(projectId);
  // ("loop" is Keep going's own, server/loop.ts: not one a chat is made with otherwise, nor a project's usual one.)
  const chat = newChat(),
    allow = o.allow && (ALLOWS.includes(o.allow) || o.allow === "loop") ? o.allow : p.defaults.allow;
  let made: { place: ChatPlace; note?: string } = { place: { kind: "folder", path: p.folder } };
  if (o.place === "worktree") made = await addTree(p, chat.id);
  else if (!isDir(p.folder)) throw new Bad(400, "The project's folder isn't there anymore.");
  p = need(projectId); // (another chat may have been added meanwhile)
  if (o.title?.trim()) chat.title = o.title.replace(/\s+/g, " ").trim().slice(0, 80);
  Object.assign(chat, {
    project: p.id,
    place: made.place,
    color: nextColor(p),
    code: { folder: made.place.path, allow },
    ...(o.startedBy ? { startedBy: o.startedBy } : {}),
  } satisfies Partial<Chat>);
  writeChat(chat);
  p.chats = [chat.id, ...p.chats.filter((id) => id !== chat.id)];
  p.updatedAt = Date.now();
  writeProject(p);
  return { chatId: chat.id, ...(made.note ? { note: made.note } : {}) };
}

/** A new chat of a project (for the chats' own tools, and the runs): its id. */
export async function newProjectChat(
  projectId: string,
  o: { model?: string; allow?: CodeAllow; place?: "folder" | "worktree"; title?: string; startedBy?: string },
): Promise<string> {
  return (await addChat(projectId, o)).chatId;
}

/** POST /api/projects/:id/chats. */
async function postChat(projectId: string, b: any) {
  const p = need(projectId);
  if (b?.place !== undefined && b.place !== "folder" && b.place !== "worktree")
    throw new Bad(400, "A chat works in the folder or in a worktree.");
  if (b?.allow !== undefined && !ALLOWS.includes(b.allow))
    throw new Bad(400, "That isn't one of the ways a chat may be allowed to work.");
  const made = await addChat(projectId, {
    model: b?.model,
    allow: b?.allow,
    place: b?.place,
    title: typeof b?.title === "string" ? b.title : undefined,
  });
  if (typeof b?.text !== "string" || !b.text.trim()) return made;
  const chat = readChat(made.chatId)!,
    model = (typeof b.model === "string" && b.model) || p.defaults.model || readSettings().ai.defaultModel;
  try {
    await startRun({
      chatId: chat.id,
      text: b.text,
      images: [],
      model,
      tools: true,
      code: { folder: chat.code!.folder, allow: chat.code!.allow },
    });
  } catch (e) {
    return { ...made, error: `The chat is there, but its first turn didn't start: ${(e as Error).message}` };
  }
  return made;
}

/** POST /api/projects: a folder becomes a project (the one there already is, when it has one); `fromChat`: with that
 *  code chat as its first chat. */
function create(b: any): Project {
  const from = typeof b?.fromChat === "string" ? readChat(b.fromChat) : null;
  if (b?.fromChat && !from) throw new Bad(404, "That chat isn't there (anymore).");
  if (from?.project && readProject(from.project)) throw new Bad(409, "That chat is already in a project.");
  const raw = typeof b?.folder === "string" && b.folder.trim() ? b.folder : from?.code?.folder;
  if (typeof raw !== "string" || !path.isAbsolute(raw) || raw.includes("\0"))
    throw new Bad(
      400,
      from
        ? "That chat doesn't work in a folder. Say which folder the project is."
        : "Say which folder: its full path.",
    );
  const folder = path.resolve(raw);
  if (!isDir(folder)) throw new Bad(400, "That folder doesn't exist (anymore).");
  const now = Date.now(),
    s = readSettings();
  const p: Project = allProjects().find((x) => fold(x.folder) === fold(folder)) ?? {
    id: crypto.randomBytes(8).toString("hex"),
    name: (typeof b?.name === "string" && b.name.trim().slice(0, 80)) || path.basename(folder) || folder,
    folder,
    createdAt: now,
    updatedAt: now,
    chats: [],
    defaults: { model: s.ai.defaultModel || "", allow: from?.code?.allow ?? "ask" },
  };
  if (from) {
    Object.assign(from, {
      project: p.id,
      place: { kind: "folder", path: folder },
      color: nextColor(p),
      code: { ...from.code, folder, allow: from.code?.allow ?? p.defaults.allow },
    } satisfies Partial<Chat>);
    // (Another folder than it worked in: the harness's session doesn't go along.)
    if (from.code && b?.folder && from.code.session && fold(path.resolve(String(b.folder))) !== fold(folder))
      delete from.code.session;
    writeChat(from);
    p.chats = [from.id, ...p.chats.filter((id) => id !== from.id)];
  }
  p.updatedAt = now;
  writeProject(p);
  usedFolder(folder);
  return p;
}

/** For Archmarshal's own tools (own/projects.ts), which check the folder themselves first: every project, a new one
 *  on a folder that exists (the one there already is, when it has one), a new name. */
export const projectList = (): Project[] => allProjects();
export const makeProject = (folder: string, name: string): Project => create({ folder, name });
export const renameProject = (id: string, name: string): Project => patch(id, { name });
/** (own/chats.ts) A chat that works in a folder becomes a chat of the project on that folder, made when there's none:
 *  what the left bar's "Make it a project" does. */
export const chatToProject = (chatId: string): Project => create({ fromChat: chatId });

function patch(id: string, b: any, page = false): Project {
  const p = need(id);
  // The project's tests: a command run as the person, so it's taken only from the project's page (code/tests.ts).
  if (b?.tests !== undefined) {
    if (!page) throw new Bad(403, "The test command is set on the project's page only.");
    const t = testsOf(b.tests);
    if (typeof t === "string") throw new Bad(400, t);
    if (t) p.tests = t;
    else delete p.tests;
  }
  if (typeof b?.name === "string" && b.name.trim()) p.name = b.name.trim().slice(0, 80);
  if (b?.defaults && typeof b.defaults === "object") {
    if (typeof b.defaults.model === "string") p.defaults.model = b.defaults.model.slice(0, 200);
    if (b.defaults.allow !== undefined) {
      if (!ALLOWS.includes(b.defaults.allow))
        throw new Bad(400, "That isn't one of the ways a chat may be allowed to work.");
      p.defaults.allow = b.defaults.allow;
    }
  }
  // The project's other folders: each one that exists, once, and none inside another (or the main one inside it).
  if (b?.folders !== undefined) {
    if (!Array.isArray(b.folders) || b.folders.length > 8)
      throw new Bad(400, "A project can have up to 8 more folders.");
    const all: { path: string; name?: string }[] = [];
    for (const f of b.folders) {
      const raw = typeof f === "string" ? f : f?.path;
      if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
        throw new Bad(400, "Say which folder: its full path.");
      const full = path.resolve(raw),
        name = typeof f?.name === "string" ? f.name.replace(/[\\/]/g, " ").trim().slice(0, 60) : "";
      if (!isDir(full)) throw new Bad(400, `${full} isn't a folder that exists.`);
      const within = (parent: string, child: string) => {
        const r = path.relative(parent, child);
        return !r || (!r.startsWith("..") && !path.isAbsolute(r));
      };
      for (const other of [p.folder, ...all.map((x) => x.path)])
        if (within(fold(other), fold(full)) || within(fold(full), fold(other)))
          throw new Bad(
            400,
            fold(other) === fold(full)
              ? `${full} is already one of the project's folders.`
              : `${full} and ${other} lie inside one another: a project's folders are separate ones.`,
          );
      all.push({ path: full, ...(name ? { name } : {}) });
    }
    if (all.length) p.folders = all;
    else delete p.folders;
  }
  // What's kept from the model (null: the usual list again).
  if (b?.hide === null) delete p.hide;
  else if (b?.hide !== undefined) {
    if (
      !Array.isArray(b.hide) ||
      b.hide.length > 60 ||
      b.hide.some(
        (h: unknown) => typeof h !== "string" || !h.trim() || h.length > 200 || h.includes("\0") || /[()]/.test(h),
      )
    )
      throw new Bad(
        400,
        "What's kept from the model is a list of up to 60 patterns like **/.env or data/backups/** (no brackets).",
      );
    p.hide = [...new Set((b.hide as string[]).map((h) => h.trim().replace(/\\/g, "/")))];
  }
  // Its office: the rooms, their looks, who sits where (null: one open office again).
  if (b?.office === null) delete p.office;
  else if (b?.office !== undefined) p.office = officeOf(b.office, p.chats);
  if (typeof b?.instructions === "string") {
    if (b.instructions.trim()) p.instructions = b.instructions.slice(0, 20_000);
    else delete p.instructions;
  }
  p.updatedAt = Date.now();
  writeProject(p);
  return p;
}

/** The project goes; its chats stay as ordinary chats, working where they did. */
function remove(id: string) {
  const p = need(id);
  for (const chatId of p.chats) {
    const c = readChat(chatId);
    if (!c || c.project !== p.id) continue;
    delete c.project;
    delete c.color;
    if (c.place?.kind === "folder") delete c.place;
    writeChat(c);
  }
  fs.rmSync(fileOf(p.id)!, { force: true });
  fs.rmSync(viewFile(p.id)!, { force: true });
  return { ok: true };
}

// ---- The routes --------------------------------------------------------------------------------------------------------

/** /api/projects and below. False: not one of them. */
export async function handleProjects(
  method: string,
  p: string,
  body: any,
  reply: Reply,
  from: { page?: boolean; query?: URLSearchParams } = {},
): Promise<boolean> {
  const parts = p.slice("/api/projects".length).split("/").filter(Boolean),
    [id, sub, chatId, what] = parts;
  try {
    if (!parts.length) {
      if (method === "GET") {
        const runs = new Map(runStates().map((r) => [r.chatId, r]));
        reply(
          200,
          allProjects().map((x) => summary(x, runs)),
        );
      } else if (method === "POST") reply(200, create(body));
      else return false;
    } else if (parts.length === 1) {
      if (method === "GET") {
        const x = need(id);
        reply(200, { ...x, chatIds: x.chats, ...summary(x) });
      } else if (method === "PATCH") reply(200, patch(id, body, from.page));
      else if (method === "DELETE") reply(200, remove(id));
      else return false;
    } else if (sub === "view" && parts.length === 2) {
      if (method === "GET") {
        need(id);
        reply(200, readLayout(id));
      } else if (method === "PUT") reply(200, writeLayout(need(id), body));
      else return false;
    } else if (sub === "tests") {
      if (!handleTests(method, need(id), parts.slice(2), from.query || null, reply)) return false;
    } else if (sub === "office") {
      if (parts.length !== 3 || chatId !== "suggest" || method !== "POST") return false;
      const r = await suggestRooms(need(id), String(body?.model || ""));
      if ("error" in r) throw new Bad(r.status, r.error);
      reply(200, r);
    } else if (sub !== "chats") return false;
    else if (parts.length === 2 && method === "POST") reply(200, await postChat(id, body));
    else if (parts.length === 4 && what === "diff" && method === "GET") reply(200, await diff(need(id), chatId));
    else if (parts.length === 4 && what === "merge" && method === "POST") reply(200, await merge(need(id), chatId));
    else if (parts.length === 4 && what === "discard" && method === "POST") reply(200, await discard(need(id), chatId));
    else return false;
  } catch (e) {
    if (e instanceof Bad) reply(e.status, { error: e.message, ...e.more });
    else reply(500, { error: String((e as Error)?.message || e) });
  }
  return true;
}
