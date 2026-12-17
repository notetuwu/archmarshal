// Source control, reading: a project's state, a file's diff, the history and a commit.
import type { GitFile } from "../../../src/code/git-types";
import { keptAway } from "../../code/ask";
import { gitForOwn as G } from "../../code/gitdo";
import type { OwnTool } from "../tools";
import { Refused } from "../where";
import {
  text,
  PROJECT,
  FOLDER,
  projectFor,
  folderFor,
  repoStatus,
  g,
  kept,
  MARK,
  where,
  plural,
  str,
  when,
} from "./common";

// ---- Source control, reading -----------------------------------------------------------------------------------------

export const gitStatus: OwnTool = {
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

export const gitDiff: OwnTool = {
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

export const gitLog: OwnTool = {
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

export const gitShow: OwnTool = {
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
