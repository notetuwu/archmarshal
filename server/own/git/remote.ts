// Source control, changing (each asked first): pulling, pushing, stashing and popping.
import { gitForOwn as G } from "../../code/gitdo";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, PROJECT, FOLDER, projectFor, folderFor, repoStatus, where, plural, g, str } from "./common";

export const gitPull: OwnTool = {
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

export const gitPush: OwnTool = {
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

export const gitStash: OwnTool = {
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

export const gitPop: OwnTool = {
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
