// Who last changed each line of a file (git blame), for the file's text as the editor has it now.
import fs from "node:fs";
import type { BlameCommit, GitBlame } from "../../../src/code/git-types";
import { Bad, at, type Ran, git } from "./run";
import { why } from "./said";
import { repoOf } from "./repo";

export const BOM = "﻿";
/** Text with its line ends as "\n" and without a byte-order mark (as the editor holds it). */
export const lf = (s: string) => (s.startsWith(BOM) ? s.slice(1) : s).replace(/\r\n?/g, "\n");
const ZERO = /^0{40}$/;

/** Who last changed each line of a file, as `git blame --porcelain` says, for the file's text as the editor has it
 *  now (saved or not: lines not saved yet are "not committed yet"). Its lines are given the line ends and byte-order
 *  mark of the file on disk, so they compare with what git has. */
export async function blame(root: string, b: any): Promise<GitBlame> {
  await repoOf(root);
  const { full, rel } = at(root, b?.path);
  if (typeof b?.text !== "string") throw new Bad(400, "Say what the file holds now.");
  if (b.text.length > 6_000_000) throw new Bad(413, "That file is too big to say who changed each line.");
  let disk = "";
  try {
    const buf = fs.readFileSync(full);
    disk = buf.subarray(0, 65536).toString("utf8");
  } catch {
    /* not on disk (yet): as git has it */
  }
  let text = lf(b.text);
  if (/\r\n/.test(disk)) text = text.replace(/\n/g, "\r\n");
  if (disk.startsWith(BOM)) text = BOM + text;
  const r = await git(root, ["blame", "--porcelain", "--contents", "-", "--", rel], {
    input: text,
    read: true,
    timeout: 30_000,
  });
  if (!r.ok) {
    if (
      /no such path|does not have any commits|bad revision|no such ref|unknown revision|not have any commits/i.test(
        r.err,
      )
    )
      return { commits: [], lines: [], none: true };
    throw why(r, "Reading who changed each line");
  }
  const commits: BlameCommit[] = [],
    index = new Map<string, number>(),
    lines: number[] = [];
  let cur = -1,
    final = 0;
  for (const l of r.out.split("\n")) {
    if (l.startsWith("\t")) {
      if (final > 0) lines[final - 1] = cur;
      continue;
    }
    const h = /^([0-9a-f]{40}) \d+ (\d+)/.exec(l);
    if (h) {
      final = Number(h[2]);
      if (ZERO.test(h[1])) {
        cur = -1;
        continue;
      }
      let i = index.get(h[1]);
      if (i === undefined) {
        i = commits.length;
        index.set(h[1], i);
        commits.push({ id: h[1], author: "", email: "", at: 0, subject: "", message: "" });
      }
      cur = i;
      continue;
    }
    if (cur < 0) continue;
    const sp = l.indexOf(" "),
      key = sp > 0 ? l.slice(0, sp) : l,
      val = sp > 0 ? l.slice(sp + 1).replace(/\r$/, "") : "";
    const c = commits[cur];
    if (key === "author") c.author = val;
    else if (key === "author-mail") c.email = val.replace(/^<|>$/g, "");
    else if (key === "author-time") c.at = Number(val) * 1000;
    else if (key === "summary") c.subject = val;
  }
  for (let i = 0; i < lines.length; i++) if (lines[i] === undefined) lines[i] = -1;
  // The whole message of each commit (the hover shows it), and who "you" are.
  const ids = commits.slice(0, 600).map((c) => c.id);
  const [msgs, me] = await Promise.all([
    ids.length
      ? git(root, ["show", "-s", "--format=%x1e%H%x1f%B", ...ids], { read: true, timeout: 20_000 })
      : Promise.resolve({ ok: true, out: "", err: "" } as Ran),
    git(root, ["config", "user.name"], { read: true, timeout: 5000 }),
  ]);
  const body = new Map<string, string>();
  for (const block of msgs.out.split("\x1e").slice(1)) {
    const at = block.indexOf("\x1f");
    body.set(block.slice(0, at), block.slice(at + 1).trim());
  }
  const name = me.out.trim();
  for (const c of commits) {
    const m = body.get(c.id) || c.subject;
    c.message = m.length > 3000 ? `${m.slice(0, 3000)}…` : m;
    if (name && c.author === name) c.mine = true;
  }
  return { commits, lines };
}
