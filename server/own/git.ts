// Archmarshal's own tools: a project's tests, its source control and a review of its changes. Mainly for a plain chat
// and the conversation's conductor ("did the tests pass?", "what changed in invoices today?", "commit that"): a code
// chat has its shell and git through the harness, so it's given only what it hasn't, the tests and the review.
//
// - Tests (server/code/tests.ts): the project's command and its last runs, a run now (asked, showing the command: it
//   runs on the computer as the person), stopping one. The command itself is the person's: it's never set or changed
//   here, and a request to is answered with where they do it.
// - Source control, through the Source control tab's own functions (server/code/gitdo.ts, `gitForOwn`), so the same
//   refusals and messages apply: reading the state, a file's diff, the history and a commit; staging, committing,
//   making and switching a branch, pulling, pushing (only ever to the branch's upstream, named in the question, never
//   forced), stashing and popping. Never offered: throwing changes away, resetting, deleting a branch, amending or
//   any other rewriting of history, merging, anything about credentials.
// - The review the Source control tab offers, by a model (asked first when it sends the diff over the internet and the
//   chat's own model doesn't).
//
// Files the project keeps from the model (its `hide` patterns, as the harness and the review apply them: keptAway) are
// never shown: they're counted, not named, and their diff is refused. Problems (the language servers) live on the page,
// so they aren't here.
import path from "node:path";
import type { Project } from "../../shared/projects";
import type { TestRun } from "../../shared/tests";
import type { GitFile, GitStatus } from "../../src/code/git-types";
import { findModel } from "../ai";
import { keptAway } from "../code/ask";
import { gitForOwn as G } from "../code/gitdo";
import { runTestsByHand, stopTests, testRuns } from "../code/tests";
import { projectList, readProject } from "../projects";
import { readChat, readSettings } from "../store";
import type { Kind, OwnContext, OwnResult, OwnTool, Proposal } from "./tools";
import { Refused } from "./where";

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
const same = (a: string, b: string) => fold(path.resolve(a)) === fold(path.resolve(b));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const when = (at: number) => new Date(at).toISOString().slice(0, 16).replace("T", " ");
const ago = (at: number) => {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 90
    ? `${s} seconds ago`
    : s < 5400
      ? `${Math.round(s / 60)} minutes ago`
      : `${Math.round(s / 3600)} hours ago`;
};
/** The names of some files, for a question ("a.ts, b.ts and 3 more"). */
const some = (list: string[], most = 12) =>
  list.length > most ? `${list.slice(0, most).join(", ")} and ${list.length - most} more` : list.join(", ");

const PROJECT = str("The project's name, id or folder. Left out: the project this chat belongs to.");
const FOLDER = str(
  "Only for a project with more than one folder: which (its path or name). Left out: its main folder.",
);

// ---- Which project, which folder -------------------------------------------------------------------------------------

/** The project a model means (its id, name or folder), or the chat's own when it names none. */
function projectFor(said: unknown, ctx: OwnContext): Project {
  const q = text(said, 500);
  if (!q) {
    const mine = readChat(ctx.chatId)?.project,
      p = mine ? readProject(mine) : null;
    if (p) return p;
    throw new Refused("Say which project: its name or id (projects_list lists them).");
  }
  const all = projectList(),
    low = q.toLowerCase(),
    asPath = path.isAbsolute(q) ? q : "";
  const hit =
    all.find((p) => p.id === q) ||
    all.find((p) => p.name.toLowerCase() === low) ||
    (asPath ? all.find((p) => same(p.folder, asPath)) : undefined) ||
    all.filter((p) => p.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!hit) throw new Refused(`There is no project "${q.slice(0, 80)}". projects_list shows the ones there are.`);
  return hit;
}

/** The folder of the project to work in: its main one, one of its others, or (a chat of the project in code mode) the
 *  folder that chat works in, which may be a copy of its own. */
function folderFor(p: Project, said: unknown, ctx: OwnContext): string {
  const chat = readChat(ctx.chatId);
  const own =
    chat?.project === p.id ? (chat.place && !chat.place.ended ? chat.place.path : chat.code?.folder) : undefined;
  const q = text(said, 500);
  if (!q) return ctx.kind === "code" && own ? own : p.folder;
  const others = p.folders || [];
  const hit =
    [p.folder, ...others.map((f) => f.path), ...(own ? [own] : [])].find((f) => path.isAbsolute(q) && same(f, q)) ||
    others.find((f) => (f.name || path.basename(f.path)).toLowerCase() === q.toLowerCase())?.path;
  if (!hit)
    throw new Refused(
      `${q.slice(0, 200)} isn't one of the folders of "${p.name}": ${[p.folder, ...others.map((f) => f.path)].join(", ")}.`,
    );
  return hit;
}

/** Runs one of the Source control tab's functions: what git refused comes back in its plain words. */
async function g<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (G.isRefusal(e)) throw new Refused(e.message);
    throw e;
  }
}
async function repoStatus(root: string, p: Project): Promise<GitStatus> {
  const s = await g(() => G.status(G.root(root)));
  if (!s.repo) throw new Refused(`The folder of "${p.name}" (${root}) isn't a git repository.`);
  return s;
}
const kept = (root: string, f: GitFile) => keptAway(root, f.path) || (!!f.from && keptAway(root, f.from));
const MARK: Record<GitFile["x"], string> = {
  M: "changed",
  A: "added",
  D: "deleted",
  R: "moved",
  U: "new, not in git yet",
  "!": "in conflict",
};
const where = (p: Project, root: string) => (same(root, p.folder) ? `"${p.name}"` : `"${p.name}" (${root})`);

// ---- Tests -----------------------------------------------------------------------------------------------------------

const SET_BY_PERSON =
  "The test command is the user's alone (it runs as them): they set or change it in the project's menu → Tests. You can't, and nothing you send reaches it.";
/** The end of what a run printed, made readable. */
function endOf(run: TestRun, lines = 40, max = 3000): string {
  let out = (run.output || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .trimEnd()
    .split("\n")
    .slice(-lines)
    .join("\n");
  if (out.length > max) out = `…${out.slice(-max)}`;
  return out || "(it printed nothing)";
}
const STATE: Record<TestRun["state"], string> = {
  running: "running",
  passed: "passed",
  failed: "failed",
  timeout: "stopped: they took too long",
  stopped: "stopped",
  replaced: "stopped: a newer run took its place",
  error: "couldn't run",
};
const runLine = (r: TestRun) =>
  `- ${when(r.startedAt)} (${ago(r.startedAt)}), ${r.by === "hand" ? "by hand" : "after a chat's turn"}: ${STATE[r.state]}${r.code != null && r.state === "failed" ? ` (exit code ${r.code})` : ""}${r.ms != null ? `, took ${Math.round(r.ms / 100) / 10} s` : ""}${r.note ? ` (${r.note})` : ""}`;
const resultOf = (r: TestRun) =>
  `The tests ${STATE[r.state]}${r.code != null && r.state === "failed" ? ` (exit code ${r.code})` : ""}${r.ms != null ? ` after ${Math.round(r.ms / 100) / 10} s` : ""}.${r.note ? ` ${r.note}` : ""} The end of what they printed:\n${endOf(r)}`;

const testsStatus: OwnTool = {
  name: "tests_status",
  label: ["Look at the tests", "Looking at the tests", "Looked at the tests"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.project),
  description: `A project's tests: its test command (set by the user), whether a run is going on, its last runs (passed or failed, when, how long) and the end of what the latest finished one printed. ${SET_BY_PERSON}`,
  parameters: { type: "object", properties: { project: PROJECT } },
  run: async (a, ctx) => {
    const p = projectFor(a.project, ctx);
    if (!p.tests?.command) return { text: `"${p.name}" has no test command. ${SET_BY_PERSON}` };
    const { runs, running } = testRuns(p.id),
      done = runs.filter((r) => r.state !== "running");
    const last = done[done.length - 1];
    return {
      text: [
        `The tests of "${p.name}": \`${p.tests.command}\`, in ${p.folder}${p.tests.afterTurn ? "; they also run by themselves after a code chat's turn that changed files" : ""}; stopped after ${p.tests.minutes || 5} minutes.`,
        running
          ? `Running now: started ${ago(running.startedAt)} (${running.by === "hand" ? "by hand" : "after a chat's turn"}).`
          : "Not running now.",
        runs.length
          ? `The last runs, latest last:\n${runs.slice(-6).map(runLine).join("\n")}`
          : "They haven't run yet.",
        last ? `The end of what the latest finished run printed:\n${endOf(last)}` : "",
        SET_BY_PERSON,
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  },
};

/** Waits for a run to end, for at most `ms` (or until the turn is stopped). */
async function waitFor(project: string, id: string, ms: number, signal?: AbortSignal): Promise<TestRun | null> {
  const until = Date.now() + ms;
  for (;;) {
    const r = testRuns(project).runs.find((x) => x.id === id);
    if (!r || r.state !== "running") return r || null;
    if (Date.now() > until || signal?.aborted) return null;
    await new Promise((done) => setTimeout(done, 250));
  }
}

const testsRun: OwnTool = {
  name: "tests_run",
  label: ["Run the tests", "Running the tests", "Ran the tests"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description: `Runs a project's tests now, with its own test command, in its folder (the user is asked first, with the command), and answers with the result: passed or failed and the end of what they printed. When they take longer than a couple of minutes it answers that they're still running: look again later with tests_status. A run going on is stopped first. ${SET_BY_PERSON}`,
  parameters: { type: "object", properties: { project: PROJECT, folder: FOLDER } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      folder = folderFor(p, a.folder, ctx),
      command = p.tests?.command;
    if (!command) throw new Refused(`"${p.name}" has no test command, so there's nothing to run. ${SET_BY_PERSON}`);
    const going = testRuns(p.id).running;
    return {
      ask: `Run the tests of "${p.name}" now? This runs ${command} in ${folder}, as you${going ? " (the run going on now is stopped first)" : ""}.`,
      go: async () => {
        // (Checked again: the person was asked about this command, in this folder.)
        const now = readProject(p.id);
        if (now?.tests?.command !== command)
          throw new Refused("The test command changed since the user was asked: nothing was run. Ask again.");
        let run: TestRun;
        try {
          run = runTestsByHand(p.id, folder);
        } catch (e) {
          throw new Refused((e as Error).message);
        }
        const wait = ctx.kind === "talk" ? 20_000 : 120_000;
        const end = await waitFor(p.id, run.id, wait, ctx.signal);
        if (!end)
          return {
            text: `The tests of "${p.name}" are still running after ${wait / 1000} seconds (\`${command}\`). They go on by themselves: look with tests_status later.`,
          };
        return { text: resultOf(end) };
      },
    };
  },
};

const testsStop: OwnTool = {
  name: "tests_stop",
  label: ["Stop the tests", "Stopping the tests", "Stopped the tests"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description: "Stops a project's tests that are running now (the user is asked first).",
  parameters: { type: "object", properties: { project: PROJECT } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      going = testRuns(p.id).running;
    if (!going) return { text: `The tests of "${p.name}" aren't running: there's nothing to stop.` };
    return {
      // (Without "how long ago": the conductor asks again when the question it would ask now differs.)
      ask: `Stop the tests of "${p.name}" that are running (${going.command}, started at ${new Date(going.startedAt).toLocaleTimeString("en-GB")})?`,
      go: async () =>
        stopTests(p.id)
          ? { text: `Stopped the tests of "${p.name}".` }
          : { text: `The tests of "${p.name}" had ended meanwhile.` },
    };
  },
};

// ---- Source control, reading -----------------------------------------------------------------------------------------

const gitStatus: OwnTool = {
  name: "git_status",
  label: ["Look at what changed", "Looking at what changed", "Looked at what changed"],
  kinds: ["chat", "talk"],
  risk: "reads",
  about: (a) => text(a.project),
  description:
    "A project's source control: its branch, the branch it pulls from and pushes to and how many commits are ahead (to push) or behind (to pull) as last fetched, a merge under way, stashes, and the changed files: staged, not staged and in conflict, each with how it changed and the lines added and removed. Files the project keeps from you are counted, not named.",
  parameters: { type: "object", properties: { project: PROJECT, folder: FOLDER } },
  run: async (a, ctx) => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const counts = await g(() => G.lineCounts(G.root(root))).catch(() => ({
      staged: new Map<string, string>(),
      changes: new Map<string, string>(),
    }));
    let hidden = 0;
    const list = (files: GitFile[], n: Map<string, string>) =>
      files
        .filter((f) => (kept(root, f) ? (hidden++, false) : true))
        .slice(0, 120)
        .map(
          (f) =>
            `- ${f.x} ${f.path}${f.from ? ` (from ${f.from})` : ""}: ${MARK[f.x]}${n.get(f.path) ? `, ${n.get(f.path)}` : ""}`,
        );
    const staged = list(s.staged, counts.staged),
      changes = list(s.changes, counts.changes),
      conflicts = list(s.conflicts, new Map());
    const head = s.detached
      ? `HEAD is on no branch (at ${s.head})`
      : s.unborn
        ? `on ${s.branch}, with no commit yet`
        : `on the branch ${s.branch} (at ${s.head})`;
    const up = s.upstream
      ? s.gone
        ? `; it followed ${s.upstream}, which isn't on the remote any more`
        : `; it follows ${s.upstream}: ${s.ahead} ahead (to push), ${s.behind} behind (to pull), as last fetched`
      : s.detached || s.unborn
        ? ""
        : "; it has no upstream yet (pushing would publish it)";
    return {
      text: [
        `${where(p, root)} is ${head}${up}.${s.doing ? ` A ${s.doing} is under way.` : ""}${s.stashes ? ` ${plural(s.stashes, "stash", "stashes")}.` : ""}${s.remotes.length ? ` Remotes: ${s.remotes.join(", ")}.` : " No remote."}`,
        conflicts.length ? `In conflict:\n${conflicts.join("\n")}` : "",
        staged.length ? `Staged (what a commit takes):\n${staged.join("\n")}` : "",
        changes.length
          ? `Changed, not staged${staged.length ? "" : " (with nothing staged, a commit takes all of these)"}:\n${changes.join("\n")}`
          : "",
        !s.staged.length && !s.changes.length && !s.conflicts.length ? "Nothing changed since the last commit." : "",
        hidden
          ? `(${plural(hidden, "more changed file is", "more changed files are")} kept from you by the project's settings: not named here.)`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  },
};

const gitDiff: OwnTool = {
  name: "git_diff",
  label: ["Look at a change", "Looking at a change", "Looked at a change"],
  kinds: ["chat", "talk"],
  risk: "reads",
  about: (a) => text(a.path),
  description:
    "The diff of one changed file of a project (as git_status names it): what isn't staged of it, or with staged true what is. A new file not in git yet: its start. Long diffs are cut.",
  parameters: {
    type: "object",
    properties: {
      project: PROJECT,
      folder: FOLDER,
      path: str("The file, as git_status names it (relative to the folder)."),
      staged: { type: "boolean", description: "true: what's staged of it. Left out: what isn't." },
    },
    required: ["path"],
  },
  run: async (a, ctx) => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      rel = text(a.path, 1000);
    if (!rel) throw new Refused("Say which file (path), as git_status names it.");
    if (keptAway(root, rel))
      throw new Refused(`${rel} is kept from you by the project's settings: nothing of it is shown.`);
    await repoStatus(root, p);
    const d = await g(() => G.fileDiff(G.root(root), rel, a.staged === true || a.staged === "true", 12_000));
    return {
      text: d.trim()
        ? `${a.staged === true || a.staged === "true" ? "Staged" : "Not staged"}, ${rel}:\n${d}`
        : `${rel} has no ${a.staged === true || a.staged === "true" ? "staged" : "unstaged"} change.`,
    };
  },
};

const gitLog: OwnTool = {
  name: "git_log",
  label: ["Look at the history", "Looking at the history", "Looked at the history"],
  kinds: ["chat", "talk"],
  risk: "reads",
  about: (a) => text(a.project),
  description:
    "A project's recent commits on its branch (and its upstream), newest first: the short id, when, who, the first line of the message, the branches and tags on it, and whether it's not pushed yet or not pulled yet.",
  parameters: {
    type: "object",
    properties: {
      project: PROJECT,
      folder: FOLDER,
      count: { type: "number", description: "How many (at most 50; 15 when left out)." },
    },
  },
  run: async (a, ctx) => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx);
    await repoStatus(root, p);
    const n = Math.min(50, Math.max(1, Math.floor(Number(a.count) || 15)));
    const h = await g(() => G.graph(G.root(root), new URLSearchParams({ limit: String(n) })));
    if (!h.commits.length) return { text: `${where(p, root)} has no commits yet.` };
    const out = new Set(h.outgoing || []),
      inc = new Set(h.incoming || []);
    const rows = h.commits.map(
      (c) =>
        `- ${c.id.slice(0, 7)} ${when(c.at)}, ${c.author}: ${c.subject}${c.refs.length ? ` [${c.refs.map((r) => r.name).join(", ")}]` : ""}${out.has(c.id) ? " (not pushed yet)" : inc.has(c.id) ? " (on the upstream, not pulled yet)" : ""}`,
    );
    return {
      text: `The latest commits of ${where(p, root)} (times in UTC), newest first:\n${rows.join("\n")}${h.more ? "\n(older ones are left out)" : ""}`,
    };
  },
};

const gitShow: OwnTool = {
  name: "git_commit_show",
  label: ["Look at a commit", "Looking at a commit", "Looked at a commit"],
  kinds: ["chat", "talk"],
  risk: "reads",
  about: (a) => text(a.commit),
  description:
    "One commit of a project (its id from git_log, 7 to 40 characters): who and when, its whole message, the files it changed, and its diff (cut when long; a merge: against its first parent).",
  parameters: {
    type: "object",
    properties: { project: PROJECT, folder: FOLDER, commit: str("The commit's id (at least its first 7 characters).") },
    required: ["commit"],
  },
  run: async (a, ctx) => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx);
    await repoStatus(root, p);
    const c = await g(() => G.commitShow(G.root(root), text(a.commit, 40), (f) => !keptAway(root, f), 14_000));
    const shown = c.changes.filter((f) => !keptAway(root, f.path)),
      hidden = c.changes.length - shown.length;
    return {
      text: [
        `Commit ${c.id.slice(0, 12)} by ${c.author}, ${when(c.at)} UTC${c.merge ? " (a merge: against its first parent)" : ""}:\n${c.message}`,
        `Files (${c.changes.length}):\n${shown
          .slice(0, 150)
          .map((f) => `- ${f.git} ${f.path}`)
          .join(
            "\n",
          )}${hidden ? `\n(${plural(hidden, "more is", "more are")} kept from you by the project's settings: not named, not shown.)` : ""}`,
        c.diff.trim() ? `The changes:\n${c.diff}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  },
};

// ---- Source control, changing (each asked first) ---------------------------------------------------------------------

/** The files a model names, as status has them among `files`: each one must be there and not kept from it. */
function named(root: string, said: unknown, files: GitFile[], what: string): string[] {
  if (!Array.isArray(said) || !said.length)
    throw new Refused("Say which files (paths, as git_status names them), or all true.");
  const out: string[] = [];
  for (const raw of said.slice(0, 500)) {
    const rel = text(raw, 1000).replace(/\\/g, "/").replace(/^\.\//, "");
    if (!rel) continue;
    if (keptAway(root, rel))
      throw new Refused(
        `${rel} is kept from you by the project's settings: you can't ${what} it. The user can, in the Source control tab.`,
      );
    if (!files.some((f) => f.path === rel))
      throw new Refused(`${rel} has nothing to ${what} (git_status shows what can be).`);
    if (!out.includes(rel)) out.push(rel);
  }
  if (!out.length) throw new Refused("Say which files.");
  return out;
}
const STAGE_PARAMS = {
  type: "object",
  properties: {
    project: PROJECT,
    folder: FOLDER,
    paths: { type: "array", items: { type: "string" }, description: "The files, as git_status names them." },
    all: { type: "boolean", description: "true: every one." },
  },
};

const gitStage: OwnTool = {
  name: "git_stage",
  label: ["Stage files", "Staging files", "Staged files"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => (a.all === true ? "everything" : Array.isArray(a.paths) ? a.paths.map((x) => text(x)).join(", ") : ""),
  description:
    "Stages changed files of a project (or all of them), so the next commit takes them. The user is asked first.",
  parameters: STAGE_PARAMS,
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const all = a.all === true || a.all === "true",
      pool = [...s.changes, ...s.conflicts];
    if (all && !pool.length) return { text: "Nothing is left to stage." };
    const paths = all ? [] : named(root, a.paths, pool, "stage");
    return {
      ask: all
        ? `Stage every change in ${where(p, root)} (${plural(pool.length, "file")}: ${some(pool.map((f) => f.path))})?`
        : `Stage ${plural(paths.length, "file")} in ${where(p, root)}: ${some(paths)}?`,
      go: async () => {
        await g(() => G.do("stage", root, all ? { all: true } : { paths }));
        return { text: `Staged ${all ? "every change" : some(paths)}. Nothing is committed yet.` };
      },
    };
  },
};

const gitUnstage: OwnTool = {
  name: "git_unstage",
  label: ["Unstage files", "Unstaging files", "Unstaged files"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => (a.all === true ? "everything" : Array.isArray(a.paths) ? a.paths.map((x) => text(x)).join(", ") : ""),
  description:
    "Unstages staged files of a project (or all of them): their changes stay in the files, only the next commit doesn't take them. The user is asked first.",
  parameters: STAGE_PARAMS,
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const all = a.all === true || a.all === "true";
    if (all && !s.staged.length) return { text: "Nothing is staged." };
    const paths = all ? [] : named(root, a.paths, s.staged, "unstage");
    return {
      ask: all
        ? `Unstage everything staged in ${where(p, root)} (${plural(s.staged.length, "file")}: ${some(s.staged.map((f) => f.path))})? The changes stay in the files.`
        : `Unstage ${plural(paths.length, "file")} in ${where(p, root)}: ${some(paths)}? The changes stay in the files.`,
      go: async () => {
        await g(() => G.do("unstage", root, all ? { all: true } : { paths }));
        return { text: `Unstaged ${all ? "everything" : some(paths)}; the changes are still in the files.` };
      },
    };
  },
};

/** What a commit would take now: the staged files, or with none staged every change. */
const toCommit = (s: GitStatus) => (s.staged.length ? s.staged : s.changes).map((f) => f.path);

const gitCommit: OwnTool = {
  name: "git_commit",
  label: ["Commit", "Committing", "Committed"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.message, 60),
  description:
    "Commits a project's staged files with a message; with nothing staged, every change (as the Source control tab's Commit does). Write a message like the project's recent ones (git_log): a first line that says what changed, at most 72 characters. The user is asked first, seeing the message and the files. It doesn't push.",
  parameters: {
    type: "object",
    properties: { project: PROJECT, folder: FOLDER, message: str("The commit's message.") },
    required: ["message"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const message =
      typeof a.message === "string"
        ? a.message
            .replace(/\r\n?/g, "\n")
            .replace(/[\u0000-\u0008\u000b-\u001f]/g, "")
            .trim()
            .slice(0, 5000)
        : "";
    if (!message) throw new Refused("Write the commit's message (message).");
    if (s.conflicts.length)
      throw new Refused(
        `There are conflicts to settle first: ${some(s.conflicts.map((f) => f.path))}. The user settles them in the Source control tab.`,
      );
    if (s.doing === "rebase")
      throw new Refused("A rebase is under way in this repository: that's for the user, in a terminal.");
    const files = toCommit(s);
    if (!files.length) return { text: "Nothing changed since the last commit, so there's nothing to commit." };
    return {
      ask: `Commit ${plural(files.length, "file")} in ${where(p, root)}${s.branch ? ` on ${s.branch}` : ""} with this message?\n\n${message}\n\n${s.staged.length ? "The staged files" : "Every change (nothing is staged)"}: ${some(files, 20)}.`,
      go: async () => {
        const now = await repoStatus(root, p),
          was = files.join("\n");
        if (toCommit(now).join("\n") !== was)
          throw new Refused(
            "The changed files aren't the ones the user was asked about any more: nothing was committed. Look again (git_status) and ask again.",
          );
        const r = await g(() => G.do("commit", root, { message }));
        return { text: `${r.said || "Committed."} It isn't pushed: git_push does that, when the user wants it.` };
      },
    };
  },
};

const gitBranch: OwnTool = {
  name: "git_branch_make",
  label: ["Make a branch", "Making a branch", "Made a branch"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.name),
  description:
    "Makes a new branch in a project, from where it is now, and switches to it (changes not committed yet come along). The user is asked first.",
  parameters: {
    type: "object",
    properties: { project: PROJECT, folder: FOLDER, name: str("The new branch's name (no spaces).") },
    required: ["name"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p),
      name = text(a.name, 200);
    if (!name) throw new Refused("Say the new branch's name (name).");
    const b = await g(() => G.branches(G.root(root)));
    if (b.branches.some((x) => !x.remote && x.name === name))
      throw new Refused(`There is a branch ${name} already: git_switch switches to it.`);
    const changed = s.staged.length + s.changes.length;
    return {
      ask: `Make the branch ${name} in ${where(p, root)} from ${s.branch || s.head || "here"}, and switch to it?${changed ? ` The ${plural(changed, "change")} not committed yet come along.` : ""}`,
      go: async () => ({
        text: (await g(() => G.do("branch", root, { name }))).said || `Made ${name} and switched to it.`,
      }),
    };
  },
};

const gitSwitch: OwnTool = {
  name: "git_switch",
  label: ["Switch branches", "Switching branches", "Switched branches"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.branch),
  description:
    "Switches a project to another branch that exists: a local one, or a remote one (origin/x: its local branch, made to follow it when there's none). Changes not committed yet come along; git refuses when they'd be overwritten. The user is asked first.",
  parameters: {
    type: "object",
    properties: {
      project: PROJECT,
      folder: FOLDER,
      branch: str("The branch's name (main, or origin/main for a remote one)."),
    },
    required: ["branch"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p),
      name = text(a.branch, 200);
    if (!name) throw new Refused("Say which branch (branch).");
    const b = await g(() => G.branches(G.root(root)));
    const br =
      b.branches.find((x) => !x.remote && x.name === name) || b.branches.find((x) => x.remote && x.name === name);
    if (!br)
      throw new Refused(
        `There's no branch ${name}. These are: ${
          b.branches
            .slice(0, 30)
            .map((x) => x.name)
            .join(", ") || "none"
        }.`,
      );
    if (!br.remote && br.current) return { text: `${where(p, root)} is on ${name} already.` };
    const local = br.remote ? name.slice(name.indexOf("/") + 1) : name,
      has = br.remote && b.branches.some((x) => !x.remote && x.name === local);
    const changed = s.staged.length + s.changes.length;
    return {
      ask: `Switch ${where(p, root)} from ${s.branch || `the commit ${s.head}`} to ${br.remote ? (has ? `its branch ${local} (it exists already; ${name} isn't merged into it)` : `a new branch ${local} that follows ${name}`) : `the branch ${name}`}?${changed ? ` The ${plural(changed, "change")} not committed yet come along.` : ""}`,
      go: async () => ({ text: (await g(() => G.do("checkout", root, { branch: name }))).said || `On ${local} now.` }),
    };
  },
};

const gitPull: OwnTool = {
  name: "git_pull",
  label: ["Pull", "Pulling", "Pulled"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description:
    "Pulls a project's branch from its upstream (merging, or rebasing when git is set so here), with the user's own credentials. The user is asked first. It may stop at conflicts, which the user settles in the Source control tab.",
  parameters: { type: "object", properties: { project: PROJECT, folder: FOLDER } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    if (s.detached || s.unborn)
      throw new Refused(
        s.detached
          ? "HEAD is on no branch, so there's nothing to pull into."
          : "There's no commit yet, so there's nothing to pull into.",
      );
    if (!s.upstream || s.gone)
      throw new Refused(
        `${s.branch} has no upstream branch to pull from${s.gone ? ` (${s.upstream} isn't on the remote any more)` : ""}.`,
      );
    return {
      ask: `Pull ${s.upstream} into ${s.branch} in ${where(p, root)}?${s.behind ? ` As last fetched it has ${plural(s.behind, "new commit")}.` : ""}${s.staged.length + s.changes.length ? " Changes not committed yet stay; git refuses when they'd be overwritten." : ""}`,
      go: async () => {
        const now = await repoStatus(root, p);
        if (now.branch !== s.branch || now.upstream !== s.upstream)
          throw new Refused("The branch changed since the user was asked: nothing was pulled. Ask again.");
        return { text: (await g(() => G.do("pull", root, {}))).said || "Pulled." };
      },
    };
  },
};

const gitPush: OwnTool = {
  name: "git_push",
  label: ["Push", "Pushing", "Pushed"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description:
    "Pushes a project's branch to its upstream (the branch it follows on the remote), with the user's own credentials; a branch with no upstream yet is published as the branch of the same name on the remote. Never forced, never to another branch. The user is asked first, with the remote and the branch. When the remote has commits this branch hasn't, it's refused: pull first.",
  parameters: { type: "object", properties: { project: PROJECT, folder: FOLDER } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const plan = await g(() => G.pushPlan(G.root(root), s));
    if (!plan.publish && !plan.ahead)
      return { text: `Nothing to push: ${plan.target} already has every commit of ${plan.branch}.` };
    const n = plan.publish ? 0 : plan.ahead;
    return {
      ask: plan.publish
        ? `Publish the branch ${plan.branch} of ${where(p, root)} to the remote ${plan.remote}, as ${plan.target}? It then follows it.`
        : `Push ${plural(n, "commit")} of ${plan.branch} in ${where(p, root)} to ${plan.target} (the remote ${plan.remote})?${s.behind ? ` As last fetched, ${plan.target} has ${plural(s.behind, "commit")} this branch hasn't, so it may be refused (nothing is ever forced).` : ""}`,
      go: async () => {
        const now = await g(() => G.pushPlan(G.root(root)));
        if (
          now.target !== plan.target ||
          now.ref !== plan.ref ||
          now.remote !== plan.remote ||
          now.branch !== plan.branch
        )
          throw new Refused("Where it would push changed since the user was asked: nothing was pushed. Ask again.");
        return { text: (await g(() => G.do("push", root, {}))).said || "Pushed." };
      },
    };
  },
};

const gitStash: OwnTool = {
  name: "git_stash",
  label: ["Stash the changes", "Stashing the changes", "Stashed the changes"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.message) || text(a.project),
  description:
    "Puts every change of a project aside (new files too), so its folder is as the last commit has it; git_stash_pop brings them back. The user is asked first.",
  parameters: {
    type: "object",
    properties: { project: PROJECT, folder: FOLDER, message: str("A few words to know the stash by (optional).") },
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p),
      message = text(a.message, 200);
    const n = new Set([...s.staged, ...s.changes].map((f) => f.path)).size;
    if (!n) return { text: "Nothing changed, so there's nothing to stash." };
    return {
      ask: `Put the ${plural(n, "changed file")} of ${where(p, root)} aside in a stash${message ? ` ("${message}")` : ""}, new ones too, so its folder is as the last commit has it? Popping the stash brings them back.`,
      go: async () => ({ text: (await g(() => G.do("stash", root, { message }))).said || "Stashed." }),
    };
  },
};

const gitPop: OwnTool = {
  name: "git_stash_pop",
  label: ["Bring back the stash", "Bringing back the stash", "Brought back the stash"],
  kinds: ["chat", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description:
    "Brings back a project's latest stash (its changes go back into the files, and the stash is dropped once they're back). The user is asked first.",
  parameters: { type: "object", properties: { project: PROJECT, folder: FOLDER } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    if (!s.stashes) return { text: `${where(p, root)} has no stash to bring back.` };
    return {
      ask: `Bring back the latest stash of ${where(p, root)}${s.stashes > 1 ? ` (of ${s.stashes})` : ""}, putting its changes back into the files?`,
      go: async () => ({ text: (await g(() => G.do("pop", root, {}))).said || "Brought back the stash." }),
    };
  },
};

// ---- The review ------------------------------------------------------------------------------------------------------

/** The model this chat answers with (its latest answer's), when it has one. */
const chatModel = (chatId: string) =>
  readChat(chatId)?.messages.findLast((m) => m.role === "assistant" && m.model)?.model || "";

const review: OwnTool = {
  name: "changes_review",
  label: ["Review the changes", "Reviewing the changes", "Reviewed the changes"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description:
    "Has a model review a project's changes that aren't committed yet (the staged ones; with nothing staged, every change), as the Source control tab's Review does: it's sent the diff and answers with problems it found, each with the file, the line, how serious and what's wrong. The model is this chat's own unless you name another (an id as provider::model). Files the project keeps from the model aren't sent. When it would send the diff to a model over the internet and this chat's own model isn't one, the user is asked first. It can take a few minutes.",
  parameters: {
    type: "object",
    properties: {
      project: PROJECT,
      folder: FOLDER,
      model: str("Optional: the model to review with (provider::model). Left out: this chat's own model."),
    },
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      root = folderFor(p, a.folder, ctx),
      s = await repoStatus(root, p);
    const mine = chatModel(ctx.chatId),
      id = text(a.model, 300) || mine || readSettings().ai.defaultModel || "";
    const found = findModel(id);
    if (!found)
      throw new Refused(
        id ? `${id} isn't among the models here.` : "There's no model to review with: name one (model).",
      );
    const files = toCommit(s),
      sent = files.filter((f) => !keptAway(root, f));
    if (!files.length) return { text: "There are no changes to review." };
    if (!sent.length)
      return {
        text: "Every changed file is kept from the model by the project's settings, so there's nothing it may look at.",
      };
    const name = `${found.model} (${found.provider.name})`;
    const doIt = async (): Promise<OwnResult> => {
      const rid = `own-${ctx.chatId}-${Date.now().toString(36)}`,
        stop = () => G.stopReview(rid);
      ctx.signal?.addEventListener("abort", stop, { once: true });
      try {
        const r = await g(() => G.review(G.root(root), { id: rid, model: id }));
        const head = `${name} reviewed the ${r.staged ? "staged changes" : "changes"} of ${where(p, root)} (it was sent the diff of ${plural(r.files.length, "file")}${r.left.length ? `; ${plural(r.left.length, "file was", "files were")} left out, too big` : ""}${r.keptAway ? `; ${plural(r.keptAway, "file is", "files are")} kept from the model and weren't sent` : ""}).`;
        if (!r.findings)
          return { text: `${head} It didn't answer in the form asked for; what it said:\n${r.said || "(nothing)"}` };
        if (!r.findings.length) return { text: `${head} It found nothing worth reporting.` };
        return {
          text: `${head} What it found, most serious first:\n${r.findings.map((f) => `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ""}: ${f.issue}`).join("\n")}`,
        };
      } finally {
        ctx.signal?.removeEventListener("abort", stop);
      }
    };
    const own = findModel(mine);
    // (Not over the internet: a model on this computer or another of the person's, or a chat already online.)
    if (found.provider.place !== "online" || (own && own.provider.place === "online")) return doIt();
    return {
      ask: `Send the diff of ${plural(sent.length, "changed file")} of ${where(p, root)} to ${name}, over the internet, for a review? ${own ? "This chat's own model runs on this computer." : ""}`.trim(),
      go: doIt,
    };
  },
};

export const gitTools: OwnTool[] = [
  testsStatus,
  testsRun,
  testsStop,
  gitStatus,
  gitDiff,
  gitLog,
  gitShow,
  gitStage,
  gitUnstage,
  gitCommit,
  gitBranch,
  gitSwitch,
  gitPull,
  gitPush,
  gitStash,
  gitPop,
  review,
];

/** For the system prompts: when to use them. A code chat has its own shell and git: only the tests and the review. */
export function gitGuide(kind: Kind): string {
  const tests =
    "A project's tests: their command and last results (tests_status), running them now (tests_run, which answers with the result) and stopping them (tests_stop). The test command is the user's alone: they set it in the project's menu → Tests; never offer to set it. A review of the changes not committed yet by a model (changes_review).";
  if (kind === "code") return tests;
  return `${tests} A project's source control: what changed (git_status), a file's diff (git_diff), the history (git_log), a commit (git_commit_show); staging (git_stage, git_unstage), committing (git_commit, with a message like the recent ones), making or switching a branch (git_branch_make, git_switch), pulling and pushing (git_pull, git_push) and stashing (git_stash, git_stash_pop). Throwing changes away, resetting, deleting branches or rewriting history aren't yours to do: the user does those in the Source control tab.`;
}
