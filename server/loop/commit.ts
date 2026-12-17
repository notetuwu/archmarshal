// Commits what a round left in the loop's copy, with its summary, and counts what changed.
import type { LoopRound } from "../../shared/loop";
import { git, who } from "../projects";
import { readChat } from "../store";
import { cutTo, type Entry } from "./base";
import { note } from "./state";

/** Commits what the round left in the copy; the round's commit ("" when nothing changed) and how much changed. */
export async function commit(e: Entry, r: LoopRound, folder: string) {
  const answer = readChat(e.chatId)?.messages.findLast((x) => x.role === "assistant" && x.at >= r.startedAt - 1000);
  const wrote =
    (answer?.parts || []).flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text.trim()] : [])).at(-1) || "";
  // (What it did, in its own words: what it gave loop_done, else the first sentences of what it wrote last.)
  const plain = wrote
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*|__|`/g, "")
    .split(/(?<=[.!?])\s+/)
    .slice(0, 2)
    .join(" ");
  r.summary = cutTo(e.mine.saidDone || plain || r.summary || "", 280) || undefined;
  // (A project without a .gitignore: what npm installed is never committed.)
  const added = await git(folder, ["add", "-A", "--", ".", ":(exclude,glob)**/node_modules/**"], {}, 180_000);
  if (added.ok && !(await git(folder, ["diff", "--cached", "--quiet"])).ok) {
    const made = await git(
      folder,
      [
        ...(await who(folder)),
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        `Round ${r.n}: ${cutTo((r.summary || "work in progress").split(/(?<=[.!?])\s/)[0], 100)}`,
      ],
      {},
      180_000,
    );
    if (!made.ok) note(r, `its work couldn't be committed (${cutTo(made.err || made.out, 160)})`);
  } else if (!added.ok) note(r, `its work couldn't be committed (${cutTo(added.err || added.out, 160)})`);
  const head = (await git(folder, ["rev-parse", "HEAD"])).out.trim(),
    since = e.mine.head || head;
  r.commit = head && head !== since ? head : "";
  const stat = r.commit ? (await git(folder, ["diff", "--shortstat", since, head])).out : "";
  r.changed = {
    files: Number(/(\d+) files? changed/.exec(stat)?.[1]) || 0,
    added: Number(/(\d+) insertions?/.exec(stat)?.[1]) || 0,
    removed: Number(/(\d+) deletions?/.exec(stat)?.[1]) || 0,
  };
}
