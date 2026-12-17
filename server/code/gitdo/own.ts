// For Archmarshal's own tools (server/own/git), as `gitForOwn`: what they may read and do in a repository.
// The same functions as the Source control tab's, so the same refusals and messages apply. Only these doings: nothing
// that throws changes away, resets, deletes a branch, amends, merges or reverts is reachable from here.
import fs from "node:fs";
import { Bad, WIN, rootOf, at, git, busy } from "./run";
import { why } from "./said";
import { repoOf } from "./repo";
import { status, branches } from "./status";
import { graph, files } from "./history";
import { lf } from "./blame";
import { stage, unstage, commit } from "./stage";
import { pushPlan, push, pull } from "./remotes";
import { checkout, newBranch, stash, pop } from "./branches";
import { reviews, review } from "./review";

/** How many lines each changed file adds and removes: what's staged, and what isn't (by path, as status names them). */
async function lineCounts(root: string): Promise<{ staged: Map<string, string>; changes: Map<string, string> }> {
  await repoOf(root);
  const born = (await git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { read: true, timeout: 5000 })).ok;
  const read = async (args: string[]) => {
    const r = await git(
      root,
      ["diff", ...args, "--numstat", "--no-renames", "--no-color", "--no-ext-diff", "--relative", "--", "."],
      { read: true, timeout: 30_000 },
    );
    const m = new Map<string, string>();
    for (const line of r.out.split(/\r?\n/)) {
      const [a, d, ...p] = line.split("\t");
      if (p.length) m.set(p.join("\t"), a === "-" ? "binary" : `+${a} -${d}`);
    }
    return m;
  };
  return { staged: born ? await read(["--cached"]) : new Map(), changes: await read([]) };
}

/** A file's diff, bounded: what's staged of it, or what isn't (for a file git doesn't track yet: its start). */
async function fileDiff(root: string, raw: unknown, staged: boolean, max: number): Promise<string> {
  await repoOf(root);
  const { full, rel } = at(root, raw);
  const tracked = (await git(root, ["ls-files", "--error-unmatch", "--", rel], { read: true, timeout: 5000 })).ok;
  if (!tracked && !staged) {
    let text = "";
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) return "";
      const buf = fs.readFileSync(full);
      text = buf.subarray(0, 8000).includes(0) ? "(a binary file)" : lf(buf.toString("utf8"));
    } catch {
      return "";
    }
    return `(a new file, not in git yet)\n${text.length > max ? `${text.slice(0, max)}\n… (${(text.length - max).toLocaleString("en")} more characters)` : text}`;
  }
  const r = await git(
    root,
    ["diff", ...(staged ? ["--cached"] : []), "--no-color", "--no-ext-diff", "--relative", "-U3", "--", rel],
    { read: true, timeout: 30_000 },
  );
  if (!r.ok) throw why(r, "Reading the change");
  const d = lf(r.out);
  return d.length > max
    ? `${d.slice(0, max)}\n… (the rest of the diff is left out: ${(d.length - max).toLocaleString("en")} more characters)`
    : d;
}

/** A commit: who, when, its message, the files it changed, and the diff of those `shown` lets through, bounded. */
async function commitShow(root: string, rawRev: unknown, shown: (path: string) => boolean, max: number) {
  const f = await files(root, new URLSearchParams({ rev: String(rawRev ?? "") }));
  const head = await git(root, ["show", "-s", "--format=%H%x1f%an%x1f%at%x1f%B", f.id], { read: true, timeout: 5000 });
  if (!head.ok) throw new Bad(404, "That commit isn't in this repository.");
  const [id = "", author = "", when = "0", ...msg] = head.out.split("\x1f");
  const ok = f.changes.filter((c) => shown(c.path)).map((c) => c.path);
  let diff = "";
  if (ok.length) {
    const r = await git(
      root,
      [
        "show",
        "--format=",
        "--diff-merges=first-parent",
        "--no-color",
        "--no-ext-diff",
        "--relative",
        "-U2",
        f.id,
        "--",
        ...ok,
      ],
      { read: true, timeout: 30_000 },
    );
    diff = lf(r.out);
    if (diff.length > max)
      diff = `${diff.slice(0, max)}\n… (the rest of the diff is left out: ${(diff.length - max).toLocaleString("en")} more characters)`;
  }
  const m = msg.join("\x1f").trim();
  return {
    id,
    author,
    at: Number(when) * 1000,
    message: m.length > 3000 ? `${m.slice(0, 3000)}…` : m,
    merge: f.merge,
    changes: f.changes,
    diff,
  };
}

/** Stops a review under way (by its id). */
const stopReview = (id: string) => reviews.get(id)?.abort();

const OWN_DOES = {
  stage: (root: string, b: { paths?: string[]; all?: boolean }) => stage(root, b),
  unstage: (root: string, b: { paths?: string[]; all?: boolean }) => unstage(root, b),
  commit: (root: string, b: { message: string }) => commit(root, { message: b.message }),
  branch: (root: string, b: { name: string }) => newBranch(root, { name: b.name }),
  checkout: (root: string, b: { branch: string }) => checkout(root, { branch: b.branch }),
  pull: async (root: string, _b: object) => {
    await repoOf(root);
    return pull(root);
  },
  push: async (root: string, _b: object) => {
    await repoOf(root);
    return push(root, undefined, true);
  },
  stash: (root: string, b: { message?: string }) => stash(root, { message: b.message }),
  pop: (root: string, _b: object) => pop(root),
};
/** One of the doings the own tools may do, one at a time in a repository as the tab's are. */
async function ownDo<K extends keyof typeof OWN_DOES>(
  what: K,
  rawRoot: string,
  b: Parameters<(typeof OWN_DOES)[K]>[1],
): Promise<{ ok: boolean; said?: string }> {
  if (!Object.hasOwn(OWN_DOES, what)) throw new Bad(400, "That isn't done from here.");
  const root = rootOf(rawRoot),
    key = WIN ? root.toLowerCase() : root;
  if (busy.has(key))
    throw new Bad(409, "Git is still doing something else in this repository. Try again when it's done.");
  busy.add(key);
  try {
    return await (OWN_DOES[what] as (r: string, b: unknown) => Promise<{ ok: boolean; said?: string }>)(root, b);
  } finally {
    busy.delete(key);
  }
}

export const gitForOwn = {
  root: rootOf,
  status,
  branches,
  graph,
  lineCounts,
  fileDiff,
  commitShow,
  pushPlan,
  review,
  stopReview,
  do: ownDo,
  /** A refusal of git's (in plain words), as against anything else that went wrong. */
  isRefusal: (e: unknown): e is Error => e instanceof Bad,
};
