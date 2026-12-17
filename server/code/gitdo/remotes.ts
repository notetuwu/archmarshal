// Push, pull, fetch and sync, with the person's own credentials (git never asks: it couldn't be answered here).
import type { GitStatus } from "../../../src/code/git-types";
import { Bad, git, NET, sshIsOwn } from "./run";
import { why } from "./said";
import { repoOf } from "./repo";
import { status } from "./status";

// ---- Remotes ----------------------------------------------------------------------------------------------------------

/** The remote a branch without an upstream is published to: "origin" when there is one, else the only one. */
function remoteFor(s: GitStatus): string {
  if (!s.remotes.length)
    throw new Bad(
      400,
      "This repository has no remote to push to. Add one in a terminal (git remote add origin <address>), then publish the branch.",
    );
  return s.remotes.includes("origin") ? "origin" : s.remotes[0];
}
function onBranch(s: GitStatus, doing: string) {
  if (s.detached)
    throw new Bad(
      400,
      `HEAD isn't on a branch (it's at the commit ${s.head}), so there's nothing to ${doing}. Switch to a branch, or make one here, first.`,
    );
  if (s.unborn) throw new Bad(400, `There's no commit yet, so there's nothing to ${doing}. Commit first.`);
}

/** Where Push sends the branch: its upstream (the remote and the branch there, as git's config has them), or, without
 *  one, the branch of the same name on the remote it would be published to. */
export async function pushPlan(root: string, s?: GitStatus) {
  s ||= await status(root);
  onBranch(s, "push");
  if (!s.upstream || s.gone) {
    const remote = remoteFor(s);
    return {
      publish: true,
      remote,
      ref: `refs/heads/${s.branch}`,
      target: `${remote}/${s.branch}`,
      branch: s.branch,
      ahead: s.ahead,
    };
  }
  const [remote, ref] = await Promise.all(
    ["remote", "merge"].map(async (k) =>
      (await git(root, ["config", "--get", `branch.${s!.branch}.${k}`], { timeout: 5000, read: true })).out.trim(),
    ),
  );
  if (!remote || remote === "." || !ref.startsWith("refs/heads/"))
    throw new Bad(
      400,
      `${s.branch} follows ${s.upstream}, which isn't a branch on a remote, so it isn't pushed from here.`,
    );
  return { publish: false, remote, ref, target: s.upstream, branch: s.branch, ahead: s.ahead };
}

/** `exact`: to the upstream named in full (remote and branch), whatever git's push settings would pick (Archmarshal's
 *  own tools: only ever where the person was asked about). */
export async function push(root: string, s?: GitStatus, exact = false) {
  await sshIsOwn(root);
  s ||= await status(root);
  onBranch(s, "push");
  if (!s.upstream || s.gone) {
    const remote = remoteFor(s);
    const r = await git(root, ["push", "--set-upstream", remote, `refs/heads/${s.branch}:refs/heads/${s.branch}`], {
      timeout: NET,
      net: true,
    });
    if (!r.ok) throw why(r, "Publishing the branch");
    return { ok: true, said: `Published ${s.branch} to ${remote}.` };
  }
  if (!s.ahead) return { ok: true, said: `Nothing to push: ${s.upstream} already has every commit of ${s.branch}.` };
  const plan = exact ? await pushPlan(root, s) : null;
  const r = await git(root, plan ? ["push", plan.remote, `refs/heads/${s.branch}:${plan.ref}`] : ["push"], {
    timeout: NET,
    net: true,
  });
  if (!r.ok) throw why(r, "Pushing");
  return { ok: true, said: `Pushed ${s.ahead === 1 ? "1 commit" : `${s.ahead} commits`} to ${s.upstream}.` };
}

export async function pull(root: string, s?: GitStatus) {
  await sshIsOwn(root);
  s ||= await status(root);
  onBranch(s, "pull");
  if (!s.upstream)
    throw new Bad(400, `${s.branch} has no upstream branch to pull from. Publish it first (or set one in a terminal).`);
  if (s.gone) throw new Bad(400, `${s.upstream}, the branch ${s.branch} pulls from, isn't on the remote anymore.`);
  // As the person has set git to pull (rebase or merge); unset, a merge, as VS Code does.
  const how = (await git(root, ["config", "--get", "pull.rebase"], { timeout: 5000, read: true })).out.trim();
  const r = await git(root, ["pull", ...(how ? [] : ["--no-rebase"])], { timeout: NET, net: true });
  if (!r.ok) throw why(r, "Pulling");
  return {
    ok: true,
    said: /Already up to date/i.test(r.out)
      ? `${s.branch} was already up to date.`
      : `Pulled ${s.upstream} into ${s.branch}.`,
  };
}

export async function fetchAll(root: string) {
  await repoOf(root);
  await sshIsOwn(root);
  const s = await status(root);
  if (!s.remotes.length) throw new Bad(400, "This repository has no remote to fetch from.");
  const r = await git(root, ["fetch", "--all", "--prune"], { timeout: NET, net: true });
  if (!r.ok) throw why(r, "Fetching");
  const after = await status(root);
  return {
    ok: true,
    said: after.behind
      ? `Fetched: ${after.behind === 1 ? "1 commit" : `${after.behind} commits`} to pull into ${after.branch}.`
      : "Fetched. Nothing new for this branch.",
  };
}

export async function sync(root: string) {
  await repoOf(root);
  let s = await status(root);
  onBranch(s, "sync");
  if (!s.upstream || s.gone) return push(root, s);
  // (Pulled always, as VS Code does: the remote may have new commits since the last fetch.)
  const said: string[] = [];
  const pulled = await pull(root, s);
  s = await status(root);
  if (!/already up to date/.test(pulled.said)) said.push(pulled.said);
  if (s.ahead) said.push((await push(root, s)).said);
  return { ok: true, said: said.join(" ") || `${s.branch} and ${s.upstream} were already the same.` };
}
