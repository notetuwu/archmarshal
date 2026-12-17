// Reading a repository's history: the commits for the graph, and the files one commit changed.
import type { GitGraph, GitRef, GraphCommit } from "../../../src/code/git-types";
import { Bad, git } from "./run";
import { why } from "./said";
import { repoOf } from "./repo";
import { revOf } from "./branches";

/** "HEAD -> main, tag: v1, origin/main" as %D says it: the refs on a commit, sorted as they're shown. */
function refsOf(d: string, remotes: string[]): { refs: GitRef[]; head: boolean } {
  const refs: GitRef[] = [];
  let head = false;
  for (const raw of d
    .split(", ")
    .map((x) => x.trim())
    .filter(Boolean)) {
    if (raw === "HEAD") {
      head = true;
      refs.push({ name: "HEAD", kind: "head" });
    } else if (raw.startsWith("HEAD -> ")) {
      head = true;
      refs.push({ name: raw.slice(8), kind: "head" });
    } else if (raw.startsWith("tag: ")) refs.push({ name: raw.slice(5), kind: "tag" });
    else if (raw.endsWith("/HEAD") && remotes.some((r) => raw === `${r}/HEAD`)) continue;
    else refs.push({ name: raw, kind: remotes.some((r) => raw.startsWith(`${r}/`)) ? "remote" : "branch" });
  }
  const order = { head: 0, branch: 1, remote: 2, tag: 3 };
  return { refs: refs.sort((a, b) => order[a.kind] - order[b.kind]), head };
}

export async function graph(root: string, q: URLSearchParams): Promise<GitGraph> {
  await repoOf(root);
  const all = q.get("all") === "1";
  const skip = Math.max(0, Math.floor(Number(q.get("skip")) || 0)),
    limit = Math.min(400, Math.max(1, Math.floor(Number(q.get("limit")) || 120)));
  const [hasHead, up, remotes] = await Promise.all([
    git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { read: true, timeout: 5000 }),
    git(root, ["rev-parse", "--symbolic-full-name", "@{u}"], { read: true, timeout: 5000 }),
    git(root, ["remote"], { read: true, timeout: 5000 }),
  ]);
  const upstream = up.ok ? up.out.trim() : "";
  const from = all
    ? ["--branches", "--remotes", "--tags", ...(hasHead.ok ? ["HEAD"] : [])]
    : hasHead.ok
      ? ["HEAD", ...(upstream ? [upstream] : [])]
      : [];
  if (!from.length) return { commits: [], more: false };
  const r = await git(
    root,
    [
      "log",
      "--topo-order",
      "--decorate=short",
      "--format=%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f%b",
      `--skip=${skip}`,
      `--max-count=${limit + 1}`,
      ...from,
      "--",
    ],
    { read: true, timeout: 30_000 },
  );
  if (!r.ok && !/does not have any commits|unknown revision/.test(r.err)) throw why(r, "Reading the history");
  const names = remotes.out.split(/\r?\n/).filter(Boolean);
  const commits: GraphCommit[] = r.out
    .split("\x1e")
    .slice(1)
    .map((block) => {
      const [id = "", parents = "", author = "", email = "", when = "0", d = "", subject = "", ...body] =
        block.split("\x1f");
      const { refs, head } = refsOf(d, names);
      const b = body.join("\x1f").trim();
      return {
        id,
        parents: parents.split(" ").filter(Boolean),
        author,
        email,
        at: Number(when) * 1000,
        subject,
        body: b.length > 3000 ? `${b.slice(0, 3000)}…` : b,
        refs,
        ...(head ? { head } : {}),
      };
    })
    .filter((c) => c.id);
  const out: GitGraph = { commits: commits.slice(0, limit), more: commits.length > limit };
  if (!skip && upstream && hasHead.ok) {
    const lr = await git(root, ["rev-list", "--left-right", "--max-count=2000", `HEAD...${upstream}`], {
      read: true,
      timeout: 10_000,
    });
    const ids = lr.out.split(/\r?\n/).filter(Boolean);
    out.outgoing = ids.filter((x) => x[0] === "<").map((x) => x.slice(1));
    out.incoming = ids.filter((x) => x[0] === ">").map((x) => x.slice(1));
  }
  return out;
}

/** The files a commit changed (those in the folder), against its first parent: for a merge, what it brought in
 *  (workspace/history.ts's own answer lists none for a merge). */
export async function files(root: string, q: URLSearchParams) {
  const { prefix } = await repoOf(root);
  const id = revOf(q.get("rev"));
  const parents = (await git(root, ["rev-list", "--parents", "-n", "1", id], { timeout: 5000, read: true })).out
    .trim()
    .split(" ")
    .slice(1);
  const r = await git(
    root,
    [
      "diff-tree",
      "--no-commit-id",
      "--name-status",
      "-r",
      "-M",
      "-z",
      ...(parents.length ? [parents[0], id] : ["--root", id]),
    ],
    { timeout: 15_000, read: true },
  );
  if (!r.ok) throw new Bad(404, "That commit isn't in this repository.");
  const parts = r.out.split("\0"),
    changes: { path: string; git: "M" | "A" | "D" }[] = [];
  for (let i = 0; i + 1 < parts.length; i++) {
    const s = parts[i].trim()[0];
    if (!s) continue;
    if (s === "R" || s === "C") {
      const from = parts[++i],
        to = parts[++i];
      if (s === "R") changes.push({ path: from, git: "D" });
      changes.push({ path: to, git: "A" });
    } else changes.push({ path: parts[++i], git: s === "A" ? "A" : s === "D" ? "D" : "M" });
  }
  return {
    id,
    merge: parents.length > 1,
    changes: changes.filter((c) => c.path.startsWith(prefix)).map((c) => ({ ...c, path: c.path.slice(prefix.length) })),
  };
}
