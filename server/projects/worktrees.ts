// A chat's own worktree (data/worktrees/<project>/<chat>): made, found, and what was changed in it.
import fs from "node:fs";
import path from "node:path";
import { readChat } from "../store";
import { runStates } from "../runs";
import type { ChatPlace, Project } from "../../shared/projects";
import type { Chat } from "../../shared/types";
import { type Mark, TREES, MAX_PATCH, Bad, isDir, within, short } from "./common";
import { git, said, dirty } from "./git";

/** Where a chat's worktree is (its top), and its branch. Always inside data/worktrees. */
export function treeOf(p: Project, chatId: string): { top: string; branch: string; index: string } {
  const s = short(chatId),
    top = path.join(TREES, p.id, s);
  if (s.length < 6 || !within(TREES, top)) throw new Bad(400, "That chat has no worktree.");
  return { top, branch: `archmarshal/${s}`, index: path.join(TREES, p.id, `.${s}.index`) };
}

/** A worktree for a chat: the project's repository as it was last committed, on a branch of the chat's own. */
export async function addTree(p: Project, chatId: string): Promise<{ place: ChatPlace; note?: string }> {
  if (!isDir(p.folder)) throw new Bad(400, "The project's folder isn't there anymore.");
  const prefix = await git(p.folder, ["rev-parse", "--show-prefix"]);
  if (!prefix.ok)
    throw new Bad(
      400,
      /not a git repository/i.test(prefix.err)
        ? "The project's folder isn't a git repository, so a chat can't get a copy of its own. Start it in the folder itself, or run “git init” there and commit first."
        : prefix.err || "Git couldn't be asked about the project's folder.",
    );
  const base = (await git(p.folder, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])).out.trim();
  if (!base)
    throw new Bad(
      400,
      "Nothing is committed in the project's folder yet, so there's nothing a copy could start from. Commit first.",
    );
  const t = treeOf(p, chatId);
  if (fs.existsSync(t.top)) throw new Bad(409, "That chat already has a worktree.");
  fs.mkdirSync(path.dirname(t.top), { recursive: true });
  const r = await git(p.folder, ["worktree", "add", "-b", t.branch, t.top, "HEAD"], {}, 180_000);
  if (!r.ok) throw new Bad(400, `The copy couldn't be made: ${said(r)}`);
  const changed = (await dirty(p.folder)).length;
  return {
    place: { kind: "worktree", path: path.join(t.top, prefix.out.trim()), branch: t.branch, base },
    ...(changed
      ? {
          note: `The copy starts from the last commit: ${changed === 1 ? "one change" : `${changed} changes`} in the project's folder that ${changed === 1 ? "isn't" : "aren't"} committed ${changed === 1 ? "isn't" : "aren't"} in it.`,
        }
      : {}),
  };
}

/** A chat of the project that works in a worktree which is still there. */
export function treeChat(
  p: Project,
  chatId: string,
): { chat: Chat; place: ChatPlace & { branch: string; base: string }; top: string; index: string } {
  const chat = p.chats.includes(chatId) ? readChat(chatId) : null;
  if (!chat || chat.project !== p.id) throw new Bad(404, "That chat isn't in this project.");
  const place = chat.place;
  if (place?.kind !== "worktree" || !place.branch || !place.base)
    throw new Bad(400, "That chat works in the project's folder itself: there's nothing to compare or merge.");
  if (place.ended)
    throw new Bad(
      400,
      place.ended === "merged" ? "That chat's work is already merged." : "That chat's work was thrown away.",
    );
  const t = treeOf(p, chatId);
  if (place.branch !== t.branch || !within(t.top, path.join(place.path, "x")))
    throw new Bad(400, "That chat's worktree isn't one of Archmarshal's.");
  return { chat, place: place as ChatPlace & { branch: string; base: string }, top: t.top, index: t.index };
}
export function busy(chatId: string) {
  const run = runStates().find((r) => r.chatId === chatId);
  if (run && (run.state === "working" || run.state === "waiting"))
    throw new Bad(409, "That chat is still at work. Wait until it's done, or stop it.");
}

/** What a worktree chat changed against where it started, committed or not. Looked at through an index of its own,
 *  so whatever the chat itself has staged stays as it is. */
export async function diff(p: Project, chatId: string) {
  const t = treeChat(p, chatId);
  if (!isDir(t.top)) throw new Bad(400, "That chat's worktree isn't there anymore.");
  const env = { GIT_INDEX_FILE: t.index };
  if (!fs.existsSync(t.index)) await git(t.top, ["read-tree", "HEAD"], env);
  const add = await git(t.top, ["add", "-A"], env, 180_000);
  if (!add.ok) throw new Bad(500, `The changes couldn't be read: ${said(add)}`);
  const [stat, names, patch] = await Promise.all([
    git(t.top, ["diff", "--cached", "--no-renames", "--numstat", "-z", t.place.base], env),
    git(t.top, ["diff", "--cached", "--no-renames", "--name-status", "-z", t.place.base], env),
    git(t.top, ["diff", "--cached", "--no-renames", t.place.base], env),
  ]);
  const marks = new Map<string, Mark>(),
    parts = names.out.split("\0");
  for (let i = 0; i + 1 < parts.length; i += 2)
    marks.set(parts[i + 1], parts[i][0] === "A" ? "A" : parts[i][0] === "D" ? "D" : "M");
  const files = stat.out
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [added, removed, ...rest] = line.split("\t"),
        file = rest.join("\t");
      return {
        path: file,
        git: marks.get(file) ?? ("M" as Mark),
        added: Number(added) || 0,
        removed: Number(removed) || 0,
      };
    });
  const more = patch.out.length > MAX_PATCH;
  return {
    files,
    patch: more ? patch.out.slice(0, patch.out.lastIndexOf("\n", MAX_PATCH) + 1) : patch.out,
    ...(more ? { more } : {}),
  };
}
