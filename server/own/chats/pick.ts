// Which project or chat a model means, and what a turn of a chat is started with.
import path from "node:path";
import type { CodeAllow } from "../../../shared/code";
import type { Project } from "../../../shared/projects";
import type { Chat } from "../../../shared/types";
import * as projects from "../../projects";
import { type ChatInfo, chatInfos, readChat, readSettings } from "../../store";
import type { OwnContext } from "../tools";
import { Refused } from "../where";
import { text, projectOf, modelOf } from "./helpers";

/** The project a model means: its id or name (or "none"). */
export function pickProject(said: unknown): Project {
  const q = text(said, 500),
    all = projects.projectList();
  const low = q.toLowerCase(),
    asPath = path.isAbsolute(q) ? path.resolve(q).toLowerCase() : "";
  const hit =
    all.find((p) => p.id === q) ||
    all.find((p) => p.name.toLowerCase() === low) ||
    (asPath ? all.find((p) => p.folder.toLowerCase() === asPath) : undefined) ||
    all.filter((p) => p.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!q || !hit) throw new Refused(`There is no project "${q.slice(0, 80)}". projects_list shows the ones there are.`);
  return hit;
}

/** The chat a model means: its id (or the start of it, 6 characters or more), its title, or words of its title that
 *  fit one chat only; the chats this one started first, then those of its project, then all. */
export function pickChat(me: Chat | null, said: unknown): Chat {
  const q = text(said, 300);
  if (!q) throw new Refused("Say which chat: its id or its title (chats_list).");
  const exact = readChat(q);
  if (exact) return exact;
  const all = chatInfos(),
    low = q.toLowerCase();
  const near = (l: ChatInfo[]) => [
    l.filter((c) => me && c.startedBy === me.id),
    l.filter((c) => me?.project && c.project === me.project),
    l,
  ];
  const one = (l: ChatInfo[]) => (l.length === 1 ? l[0] : undefined);
  // (Found by its info, then read whole, as the callers want it.)
  const whole = (c?: ChatInfo) => (c ? readChat(c.id) : null);
  const byId = q.length >= 6 ? whole(one(all.filter((c) => c.id.startsWith(q)))) : null;
  if (byId) return byId;
  for (const l of near(all.filter((c) => c.title.toLowerCase() === low)))
    if (l.length) {
      const c = whole(one(l));
      if (c) return c;
      break;
    }
  for (const l of near(all.filter((c) => c.title.toLowerCase().includes(low)))) {
    const c = whole(one(l));
    if (c) return c;
  }
  const many = all.filter((c) => c.title.toLowerCase().includes(low)).length;
  throw new Refused(
    many > 1
      ? `More than one chat fits "${q.slice(0, 80)}": say its id (chats_list with words shows them).`
      : `There is no chat "${q.slice(0, 80)}". chats_list finds the ones there are.`,
  );
}
export const me = (ctx: OwnContext) => readChat(ctx.chatId);
export const named = (c: Chat) => {
  const p = projectOf(c);
  return `the chat "${c.title}"${p ? ` in the project "${p.name}"` : ""}`;
};

/** What a turn of this chat is started with: its own model and folder, as it last worked. */
export function turnFor(chat: Chat, fallbackModel: string) {
  const project = projectOf(chat);
  const model = modelOf(chat) || project?.defaults.model || fallbackModel || readSettings().ai.defaultModel;
  const folder = chat.place?.path || chat.code?.folder || "";
  const allow: CodeAllow = chat.code?.allow || project?.defaults.allow || "ask";
  return { chatId: chat.id, images: [], model, tools: true, ...(folder ? { code: { folder, allow } } : {}) };
}
