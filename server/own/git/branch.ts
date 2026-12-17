// Source control, changing (each asked first): making and switching a branch.
import { gitForOwn as G } from "../../code/gitdo";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, PROJECT, FOLDER, str, projectFor, folderFor, repoStatus, g, where, plural } from "./common";

export const gitBranch: OwnTool = {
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

export const gitSwitch: OwnTool = {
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
