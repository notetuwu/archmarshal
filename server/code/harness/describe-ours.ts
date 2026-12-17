// The steps of Archmarshal's own tools (code/mcp.ts): the chat's browser, deep research, Keep going's tools, the
// app's own tools (own/tools.ts) and the other chats, each with its label in the tense it's in.
import type { CodeStep } from "../../../shared/code";
import { ownLabel } from "../../own/tools";
import { readChat } from "../../store";
import { cut, OURS, short } from "./common";
import type { Tense } from "./describe";

/** Archmarshal's own chat tools that keep the look they had as the project's chat tools (an agent's step, the message shown). */
const CHATTING = ["chat_start", "chat_send", "chat_read", "chats_list"];
/** The other chats' steps, in the three tenses. */
const CHAT_WORDS: Record<string, [string, string, string]> = {
  chat_start: ["Start a chat", "Starting a chat", "Started a chat"],
  chat_send: ["Send a message to", "Sending a message to", "Sent a message to"],
  chat_read: ["Read the answer of", "Reading the answer of", "Read the answer of"],
  chats_list: ["Look for chats", "Looking for chats", "Looked for chats"],
  models_list: ["Look at the models", "Looking at the models", "Looked at the models"],
};

/** Fills the step of a call of one of Archmarshal's own tools (`tool` starts with OURS): describe.ts's part for them. */
export function describeOurs(step: CodeStep, tool: string, i: any, tense: Tense) {
  if (tool.startsWith(`${OURS}browser_`)) {
    // The chat's own browser (code/browser.ts).
    step.kind = "web";
    const name = tool.slice(OURS.length + 8),
      q = (s: unknown, n = 40) => `“${short(String(s), n)}”`;
    let where = typeof i.url === "string" ? i.url : "";
    // (A file: its name. A page: where it is, without the "http://".)
    if (
      /^[a-zA-Z]:[\\/]/.test(where) ||
      /^file:/i.test(where) ||
      (!/^[a-z][a-z0-9+.-]*:\/\//i.test(where) &&
        !/^(localhost|\d+\.\d+\.\d+\.\d+)(:|\/|$)/i.test(where) &&
        /[\\/.]/.test(where) &&
        !/:\d+/.test(where))
    )
      where = decodeURIComponent(where.split(/[\\/]/).pop() || where);
    else
      try {
        const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(where) ? where : `http://${where}`);
        where = `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
      } catch {
        /* as written */
      }
    const words: Record<string, [string, string, string]> = {
      open: [
        `Open ${short(where || "a page", 60)}`,
        `Opening ${short(where || "a page", 60)}`,
        `Opened ${short(where || "a page", 60)}`,
      ],
      screenshot: [
        `Take a picture of the ${i.full === true ? "whole " : ""}page`,
        `Taking a picture of the ${i.full === true ? "whole " : ""}page`,
        `Took a picture of the ${i.full === true ? "whole " : ""}page`,
      ],
      click: ["Click", "Clicking", "Clicked"].map(
        (v) => `${v} ${i.text ? q(i.text) : i.selector ? short(String(i.selector), 40) : "something"}`,
      ) as [string, string, string],
      type: ["Type", "Typing", "Typed"].map(
        (v) => `${v} ${q(i.text ?? "", 30)} into ${short(String(i.selector || "a field"), 30)}`,
      ) as [string, string, string],
      scroll: ["Scroll", "Scrolling", "Scrolled"].map((v) => `${v} the page to ${short(String(i.to ?? "…"), 30)}`) as [
        string,
        string,
        string,
      ],
      text: ["Read the page", "Reading the page", "Read the page"],
      console: ["Look at the page's console", "Looking at the page's console", "Looked at the page's console"],
      viewport: ["Set", "Setting", "Set"].map(
        (v) => `${v} the browser's window to ${Number(i.width) || "?"}×${Number(i.height) || "?"}`,
      ) as [string, string, string],
    };
    step.label = words[name]?.[tense] || name;
    if (typeof i.url === "string" && i.url) step.command = i.url;
  } else if (tool === `${OURS}deep_research`) {
    step.label = ["Research on the web", "Researching on the web", "Researched on the web"][tense];
  } else if (tool.startsWith(`${OURS}loop_`)) {
    // Keep going (shared/loop.ts): what the builder tells the loop.
    step.kind = "other";
    const name = tool.slice(OURS.length + 5),
      said = name === "note" ? i.text : name === "item" ? i.evidence : i.summary;
    // (`_item`: the item's own words, known once the call came back.)
    step.label =
      name === "note"
        ? `${tense === 2 ? "Noted" : "Noting"} ${i.kind === "question" ? "a question for you" : "an assumption"}`
        : name === "item"
          ? `${i.done === true || i.done === "true" ? (tense === 2 ? "Ticked" : "Ticking") : tense === 2 ? "Not met yet" : "Marking as not met"}: ${short(String(i._item || `item ${i.id ?? "?"}`), 70)}`
          : name === "done"
            ? tense === 2
              ? "Says it's done"
              : "Saying it's done"
            : name;
    if (typeof said === "string" && said) step.command = cut(said, 4000);
  } else if (
    tool.startsWith(OURS) &&
    !CHATTING.includes(tool.slice(OURS.length)) &&
    ownLabel(tool.slice(OURS.length), i, tense) !== null
  ) {
    // Archmarshal's own tools (own/tools.ts). (While one asks, its question is `ask`: askStep.)
    step.kind = "other";
    step.label = ownLabel(tool.slice(OURS.length), i, tense)!;
  } else if (tool.startsWith(OURS)) {
    // The other chats (own/chats.ts, which code chats had first): seen, messaged, started, shown as before.
    step.kind = "agent";
    const name = tool.slice(OURS.length),
      title = typeof i.chat === "string" && i.chat ? short(readChat(i.chat)?.title || i.chat, 50) : "";
    const w = CHAT_WORDS[name];
    step.label = !w
      ? name
      : name === "chat_start"
        ? `${w[tense]}${typeof i.title === "string" && i.title ? `: ${short(i.title, 50)}` : ""}${i.wait === true && tense === 1 ? " (waiting for it)" : ""}`
        : name === "chat_send"
          ? `${w[tense]} ${title || "a chat"}${i.wait === true && tense === 1 ? " (waiting for its answer)" : ""}`
          : name === "chat_read"
            ? `${w[tense]} ${title || "a chat"}`
            : w[tense];
    const said = name === "chat_start" ? (i.message ?? i.task) : name === "chat_send" ? i.message : undefined;
    if (typeof said === "string" && said) step.command = cut(said, 4000);
  }
}
