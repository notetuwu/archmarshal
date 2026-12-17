// A worktree chat's work merged into the project's folder or thrown away, and a chat deleted with all it left.
import fs from "node:fs";
import path from "node:path";
import { DATA, deleteChat, readChat, writeChat } from "../store";
import type { Project } from "../../shared/projects";
import { TREES, Bad, isDir, fold, within } from "./common";
import { git, said, who, dirty, clashing } from "./git";
import { readProject, writeProject } from "./store";
import { treeChat, busy } from "./worktrees";

/** Takes a chat's worktree and branch away, and lets the chat go on in the project's folder. */
export async function endTree(p: Project, t: ReturnType<typeof treeChat>, how: "merged" | "discarded") {
  // The chat is told first, and at once: when the project is this very app, the merge has just changed the server's own
  // files, and the server is about to be started again under this call (while developing). What's left after that is
  // tidying, which a later start can't get wrong.
  const chat = readChat(t.chat.id) ?? t.chat;
  chat.place = { ...t.place, ended: how };
  // (The harness's session belongs to the folder that's gone: the chat starts a new one in the project's folder. A
  // loop's own way of working ends with its copy.)
  if (chat.code) chat.code = { folder: p.folder, allow: chat.code.allow === "loop" ? "edits" : chat.code.allow };
  writeChat(chat);
  const gone = await git(p.folder, ["worktree", "remove", "--force", t.top]);
  if (!gone.ok && fs.existsSync(t.top) && within(TREES, t.top)) {
    // (A file in it is held by another program, or git has lost track of it: the folder goes, then git is told.)
    try {
      fs.rmSync(t.top, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* what's held stays; git forgets it all the same */
    }
  }
  await git(p.folder, ["worktree", "prune"]);
  await git(p.folder, ["branch", "-D", t.place.branch]);
  fs.rmSync(t.index, { force: true });
  try {
    fs.rmdirSync(path.dirname(t.top));
  } catch {
    /* other chats' worktrees are in it */
  }
}

/** A chat's work goes into the project's folder: committed on its branch, then merged into the folder's branch. */
export async function merge(p: Project, chatId: string) {
  const t = treeChat(p, chatId);
  busy(chatId);
  if (!isDir(t.top)) throw new Bad(400, "That chat's worktree isn't there anymore. Discard it.");
  if (!isDir(p.folder)) throw new Bad(400, "The project's folder isn't there anymore.");
  const gitDir = (await git(p.folder, ["rev-parse", "--absolute-git-dir"])).out.trim();
  if (
    gitDir &&
    ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD"].some((n) => fs.existsSync(path.join(gitDir, n)))
  )
    throw new Bad(409, "The project's folder is in the middle of a merge or rebase of its own. Finish that first.", {
      conflicts: [],
    });

  // What the chat left uncommitted is committed on its branch (signing is left out: nobody is there to unlock a key).
  const id = await who(p.folder),
    title = t.chat.title.replace(/\s+/g, " ").trim().slice(0, 80) || "New chat";
  const staged = await git(t.top, ["add", "-A"], {}, 180_000);
  if (!staged.ok) throw new Bad(500, `The chat's changes couldn't be committed: ${said(staged)}`);
  if (!(await git(t.top, ["diff", "--cached", "--quiet"])).ok) {
    const c = await git(
      t.top,
      [...id, "-c", "commit.gpgsign=false", "commit", "-q", "-m", `Work of chat “${title}”`],
      {},
      180_000,
    );
    if (!c.ok) throw new Bad(500, `The chat's changes couldn't be committed: ${said(c)}`);
  }
  const merged = (await git(p.folder, ["diff", "--name-only", "-z", `HEAD...${t.place.branch}`])).out
    .split("\0")
    .filter(Boolean);
  if (merged.length) {
    // Files the chat changed that also have edits in the folder that aren't committed (another chat's work, say): merged
    // all the same when the two touch different lines, the folder's edits put back on top of the merge (--autostash).
    // Only lines changed on both sides stop it, before anything is touched.
    const mine = new Set((await dirty(p.folder)).map(fold)),
      both = merged.filter((f) => mine.has(fold(f)));
    if (both.length) {
      const clash = await clashing(p.folder, t.place.branch, both);
      if (clash.length)
        throw new Bad(
          409,
          `The chat changed the same lines as edits in the project's folder that aren't committed (${clash.length === 1 ? "one file" : `${clash.length} files`}). Commit or undo those edits first, or ask the chat to make its changes again on top of them. Nothing was merged.`,
          { conflicts: clash },
        );
    }
    const m = await git(
      p.folder,
      [
        ...id,
        "-c",
        "commit.gpgsign=false",
        "merge",
        "--no-ff",
        "--no-edit",
        ...(both.length ? ["--autostash"] : []),
        "-m",
        `Merge work of chat “${title}”`,
        t.place.branch,
      ],
      {},
      180_000,
    );
    if (!m.ok) {
      const conflicts = (await git(p.folder, ["diff", "--name-only", "--diff-filter=U", "-z"])).out
        .split("\0")
        .filter(Boolean);
      // (An aborted merge puts the folder's own edits back too, when they were set aside for it.)
      if (gitDir && fs.existsSync(path.join(gitDir, "MERGE_HEAD"))) await git(p.folder, ["merge", "--abort"]);
      throw new Bad(
        409,
        conflicts.length
          ? `The chat's work and the project's folder changed the same lines (${conflicts.length === 1 ? "one file" : `${conflicts.length} files`}). Nothing was merged.`
          : `It couldn't be merged: ${said(m)}`,
        { conflicts },
      );
    }
    // (Checked above, so it shouldn't: the folder's edits not going back cleanly leaves them safe in git's stash.)
    if (/autostash resulted in conflicts/i.test(`${m.out}\n${m.err}`))
      throw new Bad(
        409,
        "The chat's work was merged, but the edits that weren't committed in the project's folder didn't go back on top cleanly: they're kept in git's stash (git stash list), and the files show where they clash.",
        { conflicts: both },
      );
  }
  await endTree(p, t, "merged");
  return { ok: true, merged };
}

/** A chat's work is thrown away: its worktree and branch go. */
export async function discard(p: Project, chatId: string) {
  const t = treeChat(p, chatId);
  busy(chatId);
  await endTree(p, t, "discarded");
  return { ok: true };
}

/** A chat deleted for good, with everything it left: its copy (worktree and branch, its work thrown away), its place in
 *  its project, Keep going's pictures and notes, and its browser's profile. Refused while it works. */
export async function deleteChatFully(chatId: string) {
  busy(chatId);
  const chat = readChat(chatId);
  const p = chat?.project ? readProject(chat.project) : null;
  if (p) {
    if (chat?.place?.kind === "worktree" && !chat.place.ended) {
      try {
        await endTree(p, treeChat(p, chatId), "discarded");
      } catch {
        /* its copy is gone already */
      }
    }
  }
  // (The chat goes before its project lets go of it: else, for a moment, it would be listed among the chats of no project.)
  deleteChat(chatId);
  const now = p && readProject(p.id);
  if (now) {
    now.chats = now.chats.filter((id) => id !== chatId);
    writeProject(now);
  }
  const safe = chatId.replace(/[^\w-]/g, "_");
  for (const dir of [path.join(DATA, "loops", safe), path.join(DATA, "code", "browser", safe)]) {
    // (A browser that still runs holds its profile: what's left goes when the server next starts, see browser.ts.)
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* held */
    }
  }
}
