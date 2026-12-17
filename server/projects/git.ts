// Git, run hidden in a project's folder: its output, its words for what went wrong, who commits, what's changed,
// and which files would clash in a merge.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { NEUTRAL } from "./common";

/** Runs git in a folder, hidden, never asking anything (no editor, no password question). */
export function git(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
  timeout = 60_000,
): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((done) => {
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let size = 0;
    const child = spawn("git", ["-C", cwd, "-c", "core.quotepath=off", ...args], {
      windowsHide: true,
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_MERGE_AUTOEDIT: "no", GIT_EDITOR: "true", ...env },
    });
    child.on("error", (e: any) =>
      done({
        ok: false,
        out: "",
        err: e?.code === "ENOENT" ? "Git isn't installed on this computer." : String(e?.message || e),
      }),
    );
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size < 64e6) out.push(c);
    });
    child.stderr.on("data", (c: Buffer) => {
      if (err.length < 200) err.push(c);
    });
    child.on("close", (code) =>
      done({
        ok: code === 0,
        out: Buffer.concat(out).toString("utf8"),
        err: Buffer.concat(err).toString("utf8").trim(),
      }),
    );
  });
}
/** Git's own words for what went wrong, without its hints. */
export const said = (r: { err: string; out: string }) =>
  (r.err || r.out)
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("hint:"))
    .slice(0, 4)
    .join(" ")
    .replace(/^(fatal|error): /, "")
    .slice(0, 400);

/** Who a commit made here is by: the person, as git knows them; a neutral name only when git knows nobody. */
export async function who(cwd: string): Promise<string[]> {
  const [name, email] = await Promise.all([git(cwd, ["config", "user.name"]), git(cwd, ["config", "user.email"])]);
  return name.out.trim() && email.out.trim() ? [] : NEUTRAL;
}

/** The paths git says are changed or new in a folder's working copy (from the repository's top). */
export async function dirty(cwd: string): Promise<string[]> {
  const r = await git(cwd, ["status", "--porcelain=v1", "-z", "-uall"]);
  const parts = r.out.split("\0"),
    list: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    list.push(e.slice(3));
    if (e[0] === "R" || e[0] === "C") {
      const from = parts[++i];
      if (from) list.push(from);
    }
  }
  return list;
}

/** Which of `files` a chat's branch can't merge beside the edits the folder has in them, uncommitted: each merged three
 *  ways in memory (as committed, as edited in the folder, as the branch has it), line endings made alike. A file made,
 *  removed or binary on any side counts as clashing. Nothing in the folder is touched. */
export async function clashing(folder: string, branch: string, files: string[]): Promise<string[]> {
  const top = (await git(folder, ["rev-parse", "--show-toplevel"])).out.trim() || folder;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "am-merge-check-"));
  const lf = (s: string) => s.replace(/\r\n/g, "\n");
  const out: string[] = [];
  try {
    for (const [i, f] of files.entries()) {
      const [base, theirs] = await Promise.all([
        git(folder, ["show", `HEAD:${f}`]),
        git(folder, ["show", `${branch}:${f}`]),
      ]);
      const here = path.join(top, f);
      if (!base.ok || !theirs.ok || !fs.existsSync(here)) {
        out.push(f);
        continue;
      }
      const ours = fs.readFileSync(here, "utf8");
      if ([ours, base.out, theirs.out].some((s) => s.includes("\0"))) {
        out.push(f);
        continue;
      }
      const [o, b, t] = ["ours", "base", "theirs"].map((n) => path.join(tmp, `${i}-${n}`));
      fs.writeFileSync(o, lf(ours));
      fs.writeFileSync(b, lf(base.out));
      fs.writeFileSync(t, lf(theirs.out));
      // (merge-file answers with how many places clash: 0, and it went through.)
      if (!(await git(folder, ["merge-file", "-p", "--quiet", o, b, t])).ok) out.push(f);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return out;
}
