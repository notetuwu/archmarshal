// Chats of a project: a new one (in the folder or a worktree of its own), with its first turn when it's given one.
import { newChat, readChat, readSettings, writeChat } from "../store";
import { startRun } from "../runs";
import type { ChatPlace } from "../../shared/projects";
import type { CodeAllow } from "../../shared/code";
import type { Chat } from "../../shared/types";
import { ALLOWS, Bad, isDir } from "./common";
import { writeProject, need, nextColor } from "./store";
import { addTree } from "./worktrees";

async function addChat(
  projectId: string,
  o: { model?: string; allow?: CodeAllow; place?: "folder" | "worktree"; title?: string; startedBy?: string },
): Promise<{ chatId: string; note?: string }> {
  let p = need(projectId);
  // ("loop" is Keep going's own, server/loop/: not one a chat is made with otherwise, nor a project's usual one.)
  const chat = newChat(),
    allow = o.allow && (ALLOWS.includes(o.allow) || o.allow === "loop") ? o.allow : p.defaults.allow;
  let made: { place: ChatPlace; note?: string } = { place: { kind: "folder", path: p.folder } };
  if (o.place === "worktree") made = await addTree(p, chat.id);
  else if (!isDir(p.folder)) throw new Bad(400, "The project's folder isn't there anymore.");
  p = need(projectId); // (another chat may have been added meanwhile)
  if (o.title?.trim()) chat.title = o.title.replace(/\s+/g, " ").trim().slice(0, 80);
  Object.assign(chat, {
    project: p.id,
    place: made.place,
    color: nextColor(p),
    code: { folder: made.place.path, allow },
    ...(o.startedBy ? { startedBy: o.startedBy } : {}),
  } satisfies Partial<Chat>);
  writeChat(chat);
  p.chats = [chat.id, ...p.chats.filter((id) => id !== chat.id)];
  p.updatedAt = Date.now();
  writeProject(p);
  return { chatId: chat.id, ...(made.note ? { note: made.note } : {}) };
}

/** A new chat of a project (for the chats' own tools, and the runs): its id. */
export async function newProjectChat(
  projectId: string,
  o: { model?: string; allow?: CodeAllow; place?: "folder" | "worktree"; title?: string; startedBy?: string },
): Promise<string> {
  return (await addChat(projectId, o)).chatId;
}

/** POST /api/projects/:id/chats. */
export async function postChat(projectId: string, b: any) {
  const p = need(projectId);
  if (b?.place !== undefined && b.place !== "folder" && b.place !== "worktree")
    throw new Bad(400, "A chat works in the folder or in a worktree.");
  if (b?.allow !== undefined && !ALLOWS.includes(b.allow))
    throw new Bad(400, "That isn't one of the ways a chat may be allowed to work.");
  const made = await addChat(projectId, {
    model: b?.model,
    allow: b?.allow,
    place: b?.place,
    title: typeof b?.title === "string" ? b.title : undefined,
  });
  if (typeof b?.text !== "string" || !b.text.trim()) return made;
  const chat = readChat(made.chatId)!,
    model = (typeof b.model === "string" && b.model) || p.defaults.model || readSettings().ai.defaultModel;
  try {
    await startRun({
      chatId: chat.id,
      text: b.text,
      images: [],
      model,
      tools: true,
      code: { folder: chat.code!.folder, allow: chat.code!.allow },
    });
  } catch (e) {
    return { ...made, error: `The chat is there, but its first turn didn't start: ${(e as Error).message}` };
  }
  return made;
}
