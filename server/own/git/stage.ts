// Source control, changing (each asked first): staging, unstaging and committing.
import type { GitFile, GitStatus } from "../../../src/code/git-types";
import { keptAway } from "../../code/ask";
import { gitForOwn as G } from "../../code/gitdo";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, g, PROJECT, FOLDER, projectFor, folderFor, repoStatus, where, plural, some, str } from "./common";

// ---- Source control, changing (each asked first) ---------------------------------------------------------------------

/** The files a model names, as status has them among `files`: each one must be there and not kept from it. */
export function named(root: string, said: unknown, files: GitFile[], what: string): string[] {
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

export const gitStage: OwnTool = {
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

export const gitUnstage: OwnTool = {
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
export const toCommit = (s: GitStatus) => (s.staged.length ? s.staged : s.changes).map((f) => f.path);

export const gitCommit: OwnTool = {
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
