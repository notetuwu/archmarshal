// Staging and unstaging files (or one change of a file), and committing what's staged.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Bad, lstat, at, git } from "./run";
import { some, why } from "./said";
import { repoOf } from "./repo";
import { status } from "./status";
import { BOM, lf } from "./blame";

// ---- Doing ------------------------------------------------------------------------------------------------------------

/** The files a request names, checked (and for a moved file, where it came from too). */
export function pathsOf(root: string, raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.length) throw new Bad(400, "Say which files.");
  if (raw.length > 20_000)
    throw new Bad(400, "That's more files than can be done from here at once. Do it in a terminal.");
  return [...new Set(raw.map((p) => at(root, p).rel))];
}
export const nul = (list: string[]) => list.join("\0") + "\0";
export const FROM = ["--pathspec-from-file=-", "--pathspec-file-nul"];

export async function stage(root: string, b: any) {
  await repoOf(root);
  const paths = b?.all ? ["."] : pathsOf(root, b?.paths);
  // (A deleted file is staged as deleted: `add -A` takes it out of what's staged.)
  const here = b?.all ? paths : paths.filter((p) => lstat(path.join(root, p))),
    gone = b?.all ? [] : paths.filter((p) => !here.includes(p));
  if (here.length) {
    const r = await git(root, ["add", "-A", ...FROM], { input: nul(here), timeout: 60_000 });
    if (!r.ok) throw why(r, "Staging");
  }
  if (gone.length) {
    const r = await git(root, ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch", ...FROM], {
      input: nul(gone),
      timeout: 60_000,
    });
    if (!r.ok) throw why(r, "Staging");
  }
  return { ok: true };
}

export async function unstage(root: string, b: any) {
  await repoOf(root);
  const paths = b?.all ? ["."] : pathsOf(root, b?.paths);
  const born = (await git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { timeout: 5000 })).ok;
  const r = born
    ? await git(root, ["reset", "--quiet", "HEAD", ...FROM], { input: nul(paths), timeout: 60_000 })
    : await git(root, ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch", ...FROM], {
        input: nul(paths),
        timeout: 60_000,
      });
  // (reset says "Unstaged changes after reset" and answers 1 on some versions: that's not a failure.)
  if (!r.ok && r.err.trim()) throw why(r, "Unstaging");
  return { ok: true };
}

/** Stages one change of a file (VS Code's "Stage change" in the editor's gutter): `text` is the file as the last
 *  commit has it (`head`, as the page had it) with that one change made. When nothing of the file is staged yet, that
 *  is what's staged; when something is, the change goes in beside it (a three-way merge of the staged version, the
 *  last commit, and `text`), and an overlap is refused. The file's line ends and byte-order mark are git's. */
export async function stageChange(root: string, b: any) {
  await repoOf(root);
  const { rel } = at(root, b?.path);
  if (typeof b?.head !== "string" || typeof b?.text !== "string") throw new Bad(400, "Say which change to stage.");
  const head = await git(root, ["show", `HEAD:./${rel}`], { read: true, timeout: 10_000 });
  if (!head.ok)
    throw new Bad(
      400,
      "The last commit doesn't have this file, so there is no change of it to stage on its own. Stage the whole file.",
    );
  if (head.out.includes("\0") || head.out.includes("�"))
    throw new Bad(
      400,
      "This file isn't plain UTF-8 text, so one change of it can't be staged from here. Stage the whole file.",
    );
  if (lf(head.out) !== lf(b.head))
    throw new Bad(409, "The last commit changed meanwhile. Look at the change again, then stage it.");
  const entry = (await git(root, ["ls-files", "--stage", "--", rel], { read: true, timeout: 5000 })).out
    .split("\n")
    .filter(Boolean);
  if (entry.length !== 1 || !/^\d{6} [0-9a-f]+ 0\t/.test(entry[0]))
    throw new Bad(
      400,
      entry.length
        ? "This file is in the middle of a merge. Settle it first."
        : "What's staged has this file as deleted. Unstage that first.",
    );
  const mode = entry[0].slice(0, 6);
  const eol = /\r\n/.test(head.out) ? "\r\n" : "\n",
    bom = head.out.startsWith(BOM) ? BOM : "";
  let next = bom + lf(b.text).replace(/\n/g, eol);
  const staged = await git(root, ["show", `:./${rel}`], { read: true, timeout: 10_000 });
  if (staged.ok && staged.out !== head.out) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "am-stage-"));
    try {
      const f = (n: string, t: string) => {
        const p = path.join(dir, n);
        fs.writeFileSync(p, t);
        return p;
      };
      const r = await git(
        root,
        ["merge-file", "-p", "--quiet", f("staged", staged.out), f("head", head.out), f("change", next)],
        { read: true, timeout: 10_000 },
      );
      if (!r.ok)
        throw new Bad(
          409,
          "Some of this file is staged already, and it overlaps this change, so the change can't be staged on its own. Stage the whole file, or unstage it first.",
        );
      next = r.out;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const top = (await git(root, ["rev-parse", "--show-toplevel"], { read: true, timeout: 5000 })).out.trim();
  const { prefix } = await repoOf(root);
  const h = await git(root, ["hash-object", "-w", "--stdin", "--no-filters"], { input: next, timeout: 10_000 });
  if (!h.ok || !top) throw why(h, "Staging the change");
  const u = await git(top, ["update-index", "--cacheinfo", `${mode},${h.out.trim()},${prefix}${rel}`], {
    timeout: 10_000,
  });
  if (!u.ok) throw why(u, "Staging the change");
  return { ok: true, said: `Staged that change of "${path.basename(rel)}".` };
}

export async function commit(root: string, b: any) {
  await repoOf(root);
  const amend = !!b?.amend;
  let message = typeof b?.message === "string" ? b.message.replace(/\r\n?/g, "\n").trim() : "";
  if (message.length > 20_000) throw new Bad(400, "That message is too long for a commit.");
  const s = await status(root);
  if (s.conflicts.length)
    throw new Bad(
      400,
      `Settle the conflicts first: ${some(s.conflicts.map((c) => c.path))}. Stage each file once it's settled, then commit.`,
    );
  if (s.doing === "rebase")
    throw new Bad(400, "A rebase is under way in this repository. Go on with it (or give it up) in a terminal.");
  if (!message && s.doing === "merge") message = s.mergeMsg || "";
  if (!message && !amend) throw new Bad(400, "Write the commit's message first.");
  if (amend && s.unborn) throw new Bad(400, "There's no commit yet to amend.");
  let all = false;
  if (!s.staged.length) {
    if (s.changes.length) {
      // Nothing staged: every change in the folder goes in (VS Code's smart commit).
      const r = await git(root, ["add", "-A", "--", "."], { timeout: 60_000 });
      if (!r.ok) throw why(r, "Staging the changes");
      all = true;
    } else if (!amend && s.doing !== "merge")
      throw new Bad(400, "Nothing changed since the last commit, so there's nothing to commit.");
  }
  const args = [
    "commit",
    "--quiet",
    ...(amend ? ["--amend"] : []),
    ...(message ? ["--file=-", "--cleanup=strip"] : ["--no-edit"]),
  ];
  // (Hooks run as they do in a terminal, so this may take a while.)
  const done = await git(root, args, { input: message, timeout: 180_000 });
  if (!done.ok) {
    if (all) await git(root, ["reset", "--quiet"], { timeout: 30_000 }); // (back as it was: nothing staged)
    throw why(done, amend ? "Amending" : "The commit");
  }
  const last = (await git(root, ["log", "-1", "--format=%h%x1f%s", "--shortstat"], { timeout: 5000, read: true })).out
    .trim()
    .split(/\r?\n/);
  const [short = "", subject = ""] = (last[0] || "").split("\x1f"),
    files = Number(/(\d+) files? changed/.exec(last.join("\n"))?.[1] || 0);
  return {
    ok: true,
    short,
    subject,
    files,
    said: `${amend ? "Amended" : "Committed"} ${files ? `${files === 1 ? "1 file" : `${files} files`}: ` : ""}"${subject}" (${short})`,
  };
}
