// Renaming a chat (chat_rename) and bringing one into the project on its folder (chat_to_project).
import path from "node:path";
import * as projects from "../../projects";
import { projectsChanged } from "../../runs";
import { DATA, readChat, writeChat } from "../../store";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { placeOf, Refused } from "../where";
import { text, str, projectOf } from "./helpers";
import { me, pickChat, named } from "./pick";

export const rename: OwnTool = {
  name: "chat_rename",
  label: ["Rename a chat", "Renaming a chat", "Renamed a chat"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.name),
  description: "Gives a chat a new name (this chat too). The user is asked first.",
  parameters: {
    type: "object",
    properties: { chat: str('The chat\'s id or title; "this" for this chat.'), name: str("Its new name.") },
    required: ["chat", "name"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const self = me(ctx),
      c = text(a.chat).toLowerCase() === "this" ? self : pickChat(self, a.chat),
      name = text(a.name, 80);
    if (!c) throw new Refused("This chat isn't there any more.");
    if (!name) throw new Refused("Say the new name (name).");
    if (name === c.title) return { text: `The chat is called "${name}" already.` };
    return {
      ask: c.id === ctx.chatId ? `Rename this chat ("${c.title}") to "${name}"?` : `Rename ${named(c)} to "${name}"?`,
      go: async () => {
        const now = readChat(c.id);
        if (!now) throw new Refused("That chat isn't there any more.");
        const was = now.title;
        now.title = name;
        writeChat(now);
        projectsChanged(ctx.chatId, `Renamed the chat ${name}`);
        return { text: `The chat "${was}" is called "${name}" now.` };
      },
    };
  },
};

export const intoProject: OwnTool = {
  name: "chat_to_project",
  label: ["Put a chat in a project", "Putting a chat in a project", "Put a chat in a project"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.chat),
  description:
    "Does what the left bar's \"Make it a project\" does: a chat in code mode that isn't in a project becomes a chat of the project on the folder it works in (the one there is, or a new project made on that folder). Only that: a chat can't be moved to a project on another folder, nor out of a project. The user is asked first.",
  parameters: { type: "object", properties: { chat: str('The chat\'s id or title; "this" (default) for this chat.') } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const self = me(ctx),
      c = !text(a.chat) || text(a.chat).toLowerCase() === "this" ? self : pickChat(self, a.chat);
    if (!c) throw new Refused("This chat isn't there any more.");
    const was = projectOf(c);
    if (was)
      throw new Refused(
        `${c.id === ctx.chatId ? "This chat" : `"${c.title}"`} is in the project "${was.name}" already. A chat can't be moved out of a project or into another.`,
      );
    if (!c.code?.folder)
      throw new Refused(
        `${c.id === ctx.chatId ? "This chat" : `"${c.title}"`} doesn't work in a folder, so it can't be a chat of a project. Start a chat in the project instead (chat_start with project).`,
      );
    const known = projects
      .projectList()
      .map((p) => ({ id: p.id, name: p.name, folder: p.folder, ...(p.folders?.length ? { folders: p.folders } : {}) }));
    const place = placeOf({ folder: c.code.folder }, { projects: known, data: DATA });
    if (!place.exists) throw new Refused(`The folder ${place.folder} the chat worked in isn't there any more.`);
    const which = c.id === ctx.chatId ? "this chat" : `the chat "${c.title}"`;
    return {
      ask: place.project
        ? `Move ${which} into the project "${place.project.name}" (it works in its folder, ${place.folder})?`
        : `Make the folder ${place.folder} a project "${path.basename(place.folder)}", with ${which} as its first chat?`,
      go: async () => {
        const now = readChat(c.id);
        if (!now || (now.project && projects.readProject(now.project)))
          throw new Refused("That chat is in a project meanwhile: nothing was changed.");
        if (path.resolve(now.code?.folder || "").toLowerCase() !== place.folder.toLowerCase())
          throw new Refused("That chat works in another folder now: nothing was changed. Ask again.");
        const p = projects.chatToProject(now.id);
        projectsChanged(ctx.chatId, `Put the chat ${now.title} in the project ${p.name}`);
        return {
          text: `${which[0].toUpperCase()}${which.slice(1)} is a chat of the project "${p.name}" (${p.folder}) now. The chat shows a card that opens the project: say so, and don't go there for the user.`,
          made: { kind: "project", id: p.id, name: p.name, folder: p.folder },
        };
      },
    };
  },
};
