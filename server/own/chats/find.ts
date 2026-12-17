// Finding chats and reading one: chats_list and chat_read.
import type { Project } from "../../../shared/projects";
import type { Chat } from "../../../shared/types";
import * as projects from "../../projects";
import { lastAnswer } from "../../runs";
import { allChats, listChats } from "../../store";
import { askingOf, askWords } from "../../talk";
import type { OwnTool } from "../tools";
import { text, str, yes, stateOf, stateWords, modelOf, when, projectOf, quote } from "./helpers";
import { me, pickProject, pickChat } from "./pick";

// ---- The tools ------------------------------------------------------------------------------------------------------

export const list: OwnTool = {
  name: "chats_list",
  label: ["Look for chats", "Looking for chats", "Looked for chats"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.words) || text(a.project) || text(a.state),
  description:
    "Finds the user's chats in Archmarshal: by words in their title or messages (as Search does), by project, by what they're doing now (working, waiting for the user, finished, error), or the ones this chat started itself (its workers or tasks). Each with its id, title, project, model, what it's doing and when it was last active. Newest first. Without anything given, in a code chat of a project: that project's chats; elsewhere: the latest chats.",
  parameters: {
    type: "object",
    properties: {
      words: str("Words the chat's title or messages contain."),
      project: str("A project's name or id: only its chats. \"none\": only chats that aren't in a project."),
      state: {
        type: "string",
        enum: ["working", "waiting", "finished", "error"],
        description: "Only chats doing this now (waiting: for the user's OK or answer).",
      },
      mine: {
        type: "boolean",
        description: "true: only the chats this chat started itself (its workers, a conversation's tasks).",
      },
      limit: { type: "number", description: "How many at most (default 20, at most 50)." },
    },
  },
  run: async (a, ctx) => {
    const self = me(ctx),
      words = text(a.words, 200),
      limit = Math.max(1, Math.min(50, Math.floor(Number(a.limit) || 20)));
    let only: Project | null | "none" = null;
    if (text(a.project).toLowerCase() === "none") only = "none";
    else if (text(a.project)) only = pickProject(a.project);
    else if (ctx.kind === "code" && self?.project && !words && !a.state && !yes(a.mine))
      only = projects.readProject(self.project);
    const snippets = new Map<string, string>();
    let ids: string[] | null = null;
    if (words) {
      const hits = listChats(words);
      ids = hits.map((h) => h.id);
      for (const h of hits) if (h.snippet) snippets.set(h.id, h.snippet);
    }
    const want = text(a.state),
      all = allChats();
    const fit = (ids ? ids.map((id) => all.find((c) => c.id === id)).filter((c): c is Chat => !!c) : all).filter(
      (c) => {
        if (only === "none" && c.project) return false;
        if (only && only !== "none" && c.project !== only.id) return false;
        if (yes(a.mine) && c.startedBy !== ctx.chatId) return false;
        if (want) {
          const s = stateOf(c.id).state;
          if ((want === "finished" ? "idle" : want) !== s) return false;
        }
        return true;
      },
    );
    const names = new Map(projects.projectList().map((p) => [p.id, p.name]));
    const rows = fit.slice(0, limit).map((c) => {
      const bits = [
        stateWords(c.id),
        c.project ? `project "${names.get(c.project) || "?"}"` : "no project",
        ...(modelOf(c) ? [`model ${modelOf(c)}`] : []),
        `last active ${when(c.updatedAt)}`,
        ...(c.startedBy ? [`started by ${c.startedBy === ctx.chatId ? "this chat" : `chat ${c.startedBy}`}`] : []),
        ...(c.place?.kind === "worktree" && !c.place.ended
          ? [`works in its own copy (branch ${c.place.branch || "?"})`]
          : []),
      ];
      return `- ${c.id} "${c.title}"${c.id === ctx.chatId ? " (this chat)" : ""}: ${bits.join(", ")}${snippets.get(c.id) ? `\n    "${snippets.get(c.id)}"` : ""}`;
    });
    const what = [
      words && `with "${words}"`,
      only === "none" ? "not in a project" : only ? `in the project "${only.name}"` : "",
      want && (want === "waiting" ? "waiting for the user" : want),
      yes(a.mine) && "started by this chat",
    ]
      .filter(Boolean)
      .join(", ");
    if (!rows.length) return { text: `No chats${what ? ` ${what}` : ""}.` };
    return {
      text: `${fit.length} chat${fit.length === 1 ? "" : "s"}${what ? ` ${what}` : ""}${fit.length > rows.length ? ` (the ${rows.length} newest)` : ""}:\n${rows.join("\n")}`,
    };
  },
};

export const read: OwnTool = {
  name: "chat_read",
  label: ["Read a chat", "Reading a chat", "Read a chat"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.chat),
  description:
    "Reads another chat: what it's doing now (and what it waits for, when it waits for the user), and its last answer; or, with messages, its last few messages from both sides.",
  parameters: {
    type: "object",
    properties: {
      chat: str("The chat's id (from chats_list) or its title."),
      messages: {
        type: "number",
        description:
          "Instead of only the last answer: this many of its last messages (at most 20), each cut to its first 1,500 characters.",
      },
    },
    required: ["chat"],
  },
  run: async (a, ctx) => {
    const c = pickChat(me(ctx), a.chat),
      s = stateOf(c.id),
      asking = s.state === "waiting" ? askingOf(c) : null,
      p = projectOf(c);
    const head = `"${c.title}" (chat ${c.id}${p ? `, in the project "${p.name}"` : ""}${modelOf(c) ? `, model ${modelOf(c)}` : ""}) is ${stateWords(c.id)}.${asking ? `\n${askWords(asking)}` : ""}`;
    const n = Math.max(0, Math.min(20, Math.floor(Number(a.messages) || 0)));
    if (!n) return { text: `${head}\n\nIts last answer:\n${quote(lastAnswer(c.id), 6000)}` };
    let room = 12_000;
    const shown = c.messages
      .slice(-n)
      .map((m) => {
        const words =
          m.role === "user"
            ? m.text || ""
            : (m.parts || []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n");
        const steps =
          m.role === "assistant" ? (m.parts || []).filter((p) => p.type === "tool" || p.type === "code").length : 0;
        const who =
          m.role === "user"
            ? m.from?.chatId
              ? `Message from ${m.from.title}`
              : m.from
                ? "Keep going"
                : "The user"
            : "The answer";
        const body = words.length > 1500 ? `${words.slice(0, 1500)}…` : words;
        const line = `${who}${m.at ? ` (${when(m.at)})` : ""}${steps ? ` [${steps} step${steps === 1 ? "" : "s"}]` : ""}:\n${body.trim() || "(no text)"}`;
        room -= line.length;
        return room > 0 ? line : "";
      })
      .filter(Boolean);
    return {
      text: `${head}\n\nIts last ${shown.length} message${shown.length === 1 ? "" : "s"}:\n\n${shown.join("\n\n")}`,
    };
  },
};
