// Branches (check out, make, rename, delete), merge, revert and the stash.
import { Bad, git } from "./run";
import { why } from "./said";
import { repoOf, doingOf } from "./repo";
import { status } from "./status";

// ---- Branches, stash, merge -------------------------------------------------------------------------------------------

/** A name git takes for a new branch (refused: what git wouldn't take, and anything that reads as an option). */
async function branchName(root: string, raw: unknown): Promise<string> {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) throw new Bad(400, "Give the branch a name.");
  if (
    name.startsWith("-") ||
    !(await git(root, ["check-ref-format", "--branch", name], { timeout: 5000, read: true })).ok
  )
    throw new Bad(
      400,
      `"${name}" can't be a branch's name (no spaces, no "..", "~", "^", ":", "?", "*", "[" or "\\", and it can't start with "-" or end with "/" or ".lock").`,
    );
  return name;
}
/** A branch that exists, local (refs/heads) or remote (refs/remotes), as the page names it. */
async function existing(
  root: string,
  raw: unknown,
  kind: "heads" | "remotes" | "any",
): Promise<{ name: string; remote: boolean }> {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.startsWith("-") || name.includes("\0")) throw new Bad(400, "Say which branch.");
  for (const k of kind === "any" ? ["heads", "remotes"] : [kind])
    if ((await git(root, ["rev-parse", "--verify", "--quiet", `refs/${k}/${name}`], { timeout: 5000, read: true })).ok)
      return { name, remote: k === "remotes" };
  throw new Bad(404, `There's no branch called ${name} (anymore).`);
}
export const revOf = (raw: unknown) => {
  if (typeof raw !== "string" || !/^[0-9a-f]{7,40}$/i.test(raw)) throw new Bad(400, "Say which commit.");
  return raw.toLowerCase();
};

export async function checkout(root: string, b: any) {
  await repoOf(root);
  if (b?.commit) {
    const id = revOf(b.commit);
    const r = await git(root, ["switch", "--detach", id], { timeout: 60_000 });
    if (!r.ok) throw why(r, "Checking out the commit");
    return {
      ok: true,
      said: `HEAD is now at ${id.slice(0, 7)}, on no branch. Make a branch here to keep commits made from it.`,
    };
  }
  const br = await existing(root, b?.branch, "any");
  if (!br.remote) {
    const r = await git(root, ["switch", br.name], { timeout: 60_000 });
    if (!r.ok) throw why(r, `Switching to ${br.name}`);
    return { ok: true, said: `On ${br.name} now.` };
  }
  // A remote branch: its local branch of the same name (made to follow it when there's none yet).
  const local = br.name.slice(br.name.indexOf("/") + 1);
  const has = (
    await git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${local}`], { timeout: 5000, read: true })
  ).ok;
  const r = await git(root, has ? ["switch", local] : ["switch", "--create", local, "--track", br.name], {
    timeout: 60_000,
  });
  if (!r.ok) throw why(r, `Switching to ${local}`);
  return {
    ok: true,
    said: has
      ? `On ${local} now (it already existed here; ${br.name} wasn't merged into it).`
      : `On ${local} now, following ${br.name}.`,
  };
}

export async function newBranch(root: string, b: any) {
  await repoOf(root);
  const name = await branchName(root, b?.name);
  const from = b?.from
    ? typeof b.from === "string" && /^[0-9a-f]{7,40}$/i.test(b.from)
      ? b.from
      : (await existing(root, b.from, "any")).name
    : "";
  const r = await git(root, ["switch", "--create", name, ...(from ? ["--no-track", from] : [])], { timeout: 60_000 });
  if (!r.ok) throw why(r, `Making the branch ${name}`);
  return {
    ok: true,
    said: `Made ${name}${from ? ` from ${/^[0-9a-f]+$/i.test(from) ? from.slice(0, 7) : from}` : ""}, and switched to it.`,
  };
}

export async function rename(root: string, b: any) {
  await repoOf(root);
  const s = await status(root);
  if (s.detached) throw new Bad(400, "HEAD isn't on a branch, so there's no branch to rename.");
  const name = await branchName(root, b?.name);
  const r = await git(root, ["branch", "--move", s.branch, name], { timeout: 10_000 });
  if (!r.ok) throw why(r, "Renaming the branch");
  return { ok: true, said: `Renamed ${s.branch} to ${name}.${s.upstream ? ` It still pushes to ${s.upstream}.` : ""}` };
}

export async function remove(root: string, b: any) {
  await repoOf(root);
  const br = await existing(root, b?.name, "heads");
  const s = await status(root);
  if (br.name === s.branch) throw new Bad(400, "That's the branch you're on. Switch to another one first.");
  const r = await git(root, ["branch", b?.force === true ? "-D" : "-d", br.name], { timeout: 10_000 });
  if (!r.ok) {
    if (/not fully merged/i.test(r.err))
      throw new Bad(
        409,
        `${br.name} has commits that no other branch has: deleting it would lose them (unless they're on the remote).`,
        "unmerged",
      );
    throw why(r, `Deleting ${br.name}`);
  }
  return { ok: true, said: `Deleted the branch ${br.name}.` };
}

export async function merge(root: string, b: any) {
  await repoOf(root);
  const br = await existing(root, b?.name, "any");
  const s = await status(root);
  if (s.doing) throw new Bad(400, `A ${s.doing} is under way already. Finish it (or abort it) first.`);
  if (s.unborn) throw new Bad(400, "There's no commit on this branch yet to merge into.");
  const r = await git(root, ["merge", "--no-edit", br.name], { timeout: 120_000 });
  if (!r.ok) throw why(r, `Merging ${br.name}`);
  return {
    ok: true,
    said: /Already up to date/i.test(r.out)
      ? `${s.branch || "HEAD"} already has everything of ${br.name}.`
      : /Fast-forward/i.test(r.out)
        ? `Merged ${br.name} into ${s.branch || "HEAD"} (moved forward to it).`
        : `Merged ${br.name} into ${s.branch || "HEAD"}.`,
  };
}

export async function abort(root: string) {
  const repo = await repoOf(root);
  const doing = doingOf(repo.gitDir);
  if (!doing) throw new Bad(400, "Nothing is under way to abort.");
  const r = await git(root, [doing, "--abort"], { timeout: 60_000 });
  if (!r.ok) throw why(r, `Aborting the ${doing}`);
  return { ok: true, said: `Gave up the ${doing}: everything is as it was before it.` };
}

export async function revert(root: string, b: any) {
  await repoOf(root);
  const id = revOf(b?.id);
  const s = await status(root);
  if (s.doing) throw new Bad(400, `A ${s.doing} is under way already. Finish it (or abort it) first.`);
  const parents =
    (await git(root, ["rev-list", "--parents", "-n", "1", id], { timeout: 5000, read: true })).out.trim().split(" ")
      .length - 1;
  const r = await git(root, ["revert", "--no-edit", ...(parents > 1 ? ["-m", "1"] : []), id], { timeout: 120_000 });
  if (!r.ok) throw why(r, "Reverting the commit");
  return { ok: true, said: `Made a commit that takes back ${id.slice(0, 7)}.` };
}

export async function stash(root: string, b: any) {
  await repoOf(root);
  const s = await status(root);
  if (s.unborn) throw new Bad(400, "There's no commit yet, so nothing can be stashed. Commit first.");
  if (!s.staged.length && !s.changes.length) throw new Bad(400, "Nothing changed, so there's nothing to stash.");
  const msg = typeof b?.message === "string" ? b.message.trim().slice(0, 300) : "";
  const r = await git(root, ["stash", "push", "--include-untracked", ...(msg ? ["--message", msg] : [])], {
    timeout: 60_000,
    loose: true,
  });
  if (!r.ok) throw why(r, "Stashing");
  return {
    ok: true,
    said: "Stashed every change: the folder is as the last commit has it. Pop the stash to have them back.",
  };
}

export async function pop(root: string) {
  await repoOf(root);
  const s = await status(root);
  if (!s.stashes) throw new Bad(400, "There's no stash to pop.");
  const r = await git(root, ["stash", "pop"], { timeout: 60_000, loose: true });
  if (!r.ok) throw why(r, "Popping the stash");
  return { ok: true, said: "Popped the latest stash: its changes are back." };
}
