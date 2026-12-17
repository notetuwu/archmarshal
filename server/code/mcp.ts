// The tools Archmarshal gives a code chat of its own: the other chats (seeing them, sending one a message, starting a
// new one as a worker, reading one's answer: shared/projects.ts, "Chats talking to chats", which are Archmarshal's own
// tools now, own/chats.ts) and the models a project's chat can start one with. They're given to
// the harness as an MCP server that Archmarshal serves itself, at /mcp/<token>: a token is made for each run of a chat
// and gone when the run is, so a call says by its address which chat makes it, and nothing else can call.
//
// MCP here is its plain form ("streamable HTTP"): the harness POSTs one JSON-RPC message, and gets the answer as JSON;
// for a tool call as a stream of one message, so a call that waits for another chat (minutes) can be kept open with a
// line now and then. Nothing is ever sent unasked, so there is no stream to GET.
//
// The same server gives every code chat a browser of its own (code/browser.ts: open a page on this computer, take a
// picture of it, click, type, read it and its console), and a chat in "Keep going" (shared/loop.ts) the loop's tools:
// noting what it assumed, saying which items of the checklist it thinks are met, and that it's through. So the chat
// tools are listed only for a chat in a project, the loop's only for a chat with a loop, the browser's always.
// Archmarshal's own tools (own/tools.ts: its projects) are listed for every code chat too, and asked of the person
// in the step of their call when they change something.
import crypto from "node:crypto";
import type http from "node:http";
import type { Chat } from "../../shared/types";
import { listModels } from "../ai";
import { ports } from "../share";
import { readChat } from "../store";
import { loopItem, loopListText, loopNote, loopSaysDone, loopShot } from "../loop";
import * as browser from "./browser";
import { askStep } from "./harness";
import { isOwnMcp, ownGuide, ownMcpCall, ownMcpTools, OwnRefused } from "../own/tools";
import { unaskedChatTools } from "../own/chats";

/** One run of a chat. */
interface Token {
  chatId: string;
  stop: AbortController;
  /** Pictures can't go to this run's model inside a tool's answer: they're handed to this instead (see `mcpFor`). */ apart?: (
    p: Picture,
  ) => void;
  /** Deep research is on for this run's message (research.ts). */ research?: Research;
}
type Research = (question: string, context: string) => Promise<string>;
/** A picture the browser took, as it is given to a model. */
export interface Picture {
  name: string;
  data: string;
  type: string;
}
const tokens = new Map<string, Token>();
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/** A token for one run of a chat: the MCP config the harness is started with points at /mcp/<token>. Null: there is
 *  no such chat (or the server doesn't know its own port yet). */
/** `apart`: for a model whose server doesn't pass on a picture that stands in a tool's answer (Strata drops it
 *  there, though its model reads pictures in a message): the browser's pictures are handed to this instead, just
 *  before the tool answers, so the harness can give each to the model as a message that arrives with the answer. */
export function mcpFor(
  chatId: string,
  research?: Research,
  apart?: (p: Picture) => void,
): { url: string; done: () => void } | null {
  const chat = readChat(chatId);
  if (!chat || !ports.api) return null;
  const token = crypto.randomBytes(24).toString("hex");
  const t: Token = {
    chatId,
    stop: new AbortController(),
    ...(apart ? { apart } : {}),
    ...(research ? { research } : {}),
  };
  tokens.set(token, t);
  return {
    url: `http://127.0.0.1:${ports.api}/mcp/${token}`,
    done: () => {
      tokens.delete(token);
      t.stop.abort();
    },
  };
}

// ---- The tools ---------------------------------------------------------------------------------------------------------

const str = (description: string) => ({ type: "string", description });
// (The chats' own tools, chats_list, chat_read, chat_send, chat_start, are Archmarshal's own now: own/chats.ts.)
const TOOLS = [
  {
    name: "models_list",
    description:
      "The models a new chat can be started with: id, name, whether it runs on this computer (free, private, slower) and whether it can code (only those can be used for chat_start in a project).",
    inputSchema: { type: "object", properties: {} },
  },
];

const RESEARCH_TOOL = {
  name: "deep_research",
  description:
    "Has a question researched on the web: several searches, the best pages read, notes taken from each. Takes minutes and answers with the notes, numbered by source. Only for this message, and once. Look at the project first, so that the context says what matters.",
  inputSchema: {
    type: "object",
    properties: {
      question: str("The question to research, complete: it's all the researcher knows besides the context."),
      context: str(
        "What of the project bears on it, in a few sentences: what it is, languages, libraries and their versions, how it does this now, what the limits are. No secrets, keys, or names of people or customers.",
      ),
    },
    required: ["question", "context"],
  },
};

// The browser (code/browser.ts). Written for a small local model: when to use it, and one call as an example.
const BROWSER_TOOLS = [
  {
    name: "browser_open",
    description:
      'Opens a page in your own browser (no window; only pages on this computer) and waits until it has loaded. Answers with the page\'s title, how it loaded, and the errors of its console. Use it to look at what you built, after starting its server. Example: {"url": "http://localhost:5173"}. A file works too: {"url": "index.html"}.',
    inputSchema: {
      type: "object",
      properties: { url: str("The address (http://localhost:PORT/…), or the path of a file in your folder.") },
      required: ["url"],
    },
  },
  {
    name: "browser_screenshot",
    description:
      'Takes a picture of the open page as it is now, for you to look at: check the layout, the colours, whether anything overlaps or is missing. It also answers with what was measured on the page (sizes, colours, text that is cut off, too faint or wider than the window). Take one after every change you want to see. Example: {} for what shows in the window, {"full": true} for the whole page.',
    inputSchema: {
      type: "object",
      properties: {
        full: {
          type: "boolean",
          description: "true: the whole page from top to bottom, not only what shows in the window.",
        },
      },
    },
  },
  {
    name: "browser_click",
    description:
      'Clicks something on the open page, as a person would: by the words written on it, or by a CSS selector. Answers with what was clicked and what happened (a new page, new errors). Example: {"text": "Add item"} or {"selector": "#save"}.',
    inputSchema: {
      type: "object",
      properties: {
        text: str("The words on the button or link to click."),
        selector: str("A CSS selector, when the words aren't enough to tell it apart."),
      },
    },
  },
  {
    name: "browser_type",
    description:
      'Types text into a field of the open page, in place of what was in it (in a drop-down it picks that choice). Example: {"selector": "#name", "text": "Lamp", "enter": true}. The field\'s label or placeholder works as the selector too: {"selector": "Email", "text": "a@b.c"}.',
    inputSchema: {
      type: "object",
      properties: {
        selector: str("The field: a CSS selector, or its label or placeholder."),
        text: str("What to type."),
        enter: { type: "boolean", description: "true: press Enter afterwards (sends a form)." },
      },
      required: ["selector", "text"],
    },
  },
  {
    name: "browser_scroll",
    description:
      'Scrolls the open page. Example: {"to": "bottom"}, {"to": "top"}, {"to": "800"} (pixels from the top) or {"to": "#prices"} (until that part shows).',
    inputSchema: {
      type: "object",
      properties: { to: str('"top", "bottom", a number of pixels from the top, or a CSS selector.') },
      required: ["to"],
    },
  },
  {
    name: "browser_text",
    description:
      "Reads what is written on the open page (headings, links, buttons and fields marked), without a picture. Use it to check content or to find what can be clicked. Example: {}.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_console",
    description:
      "The errors in the open page's console and the requests that failed, since the page opened. Use it after clicking through the page to see whether anything broke. Example: {}.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_viewport",
    description:
      'Changes the size of the browser\'s window, to see the page as a phone or a small screen shows it (it starts at 1280×800). Example: {"width": 390, "height": 844} for a phone; then take a picture.',
    inputSchema: {
      type: "object",
      properties: {
        width: { type: "number", description: "Pixels wide." },
        height: { type: "number", description: "Pixels high." },
      },
      required: ["width", "height"],
    },
  },
  {
    name: "browser_inspect",
    description:
      'Answers exactly how something on the open page looks, without a picture: the styles the browser worked out (colours, opacity, blur, filters, overflow, z-index, sizes) and the box of what a CSS selector names, or, given a spot, the colour the window shows there and what lies at it, topmost first. Use it to check a colour, a blur or what covers what, instead of reading a picture\'s pixels yourself. Example: {"selector": "dialog.settings"}, {"selector": "dialog::backdrop"}, {"x": 640, "y": 400}, or {"selector": ":root", "props": ["--bg"]} for a CSS variable.',
    inputSchema: {
      type: "object",
      properties: {
        selector: str("A CSS selector; a pseudo-element works too (dialog::backdrop)."),
        x: { type: "number", description: "Pixels from the window's left (with y: the spot to look at)." },
        y: { type: "number", description: "Pixels from the window's top." },
        props: {
          type: "array",
          items: { type: "string" },
          description: 'More CSS properties or variables to report ("--accent", "line-height").',
        },
      },
    },
  },
];
// Keep going (shared/loop.ts): what the builder says to the loop instead of to the person.
const LOOP_TOOLS = [
  {
    name: "loop_note",
    description:
      'Writes down something for the person to read later, instead of asking them (nobody is there to answer). kind "assumption": you had to decide something yourself; say what and why. kind "question": something only they can answer; it is shown to them at the end. Then go on with the work. Example: {"kind": "assumption", "text": "Prices are in euros: the sample data uses €."}.',
    inputSchema: {
      type: "object",
      properties: { kind: { type: "string", enum: ["assumption", "question"] }, text: str("One or two sentences.") },
      required: ["kind", "text"],
    },
  },
  {
    name: "loop_item",
    description:
      'Says that an item of the checklist is met (or not met after all), with what shows it: a test\'s name, a picture\'s name, what the console says. Call it when you have checked the item, not when you have only written the code. Your word doesn\'t close the item: the checks and the judge decide after the round. Example: {"id": "3", "done": true, "evidence": "Picture r2-1.png shows the list with three items; npm test passes (list.test.js)."}.',
    inputSchema: {
      type: "object",
      properties: {
        id: str("The item's id, as in the checklist."),
        done: { type: "boolean", description: "true: met. false: not met (yet, or any more)." },
        evidence: str("What shows it, in a sentence."),
      },
      required: ["id", "done", "evidence"],
    },
  },
  {
    name: "loop_done",
    description:
      'Says that you believe every item of the checklist is met. Call it only after you have run and looked at what you built. Then end your turn: the checks and the judge look next, and you are told what they found. Example: {"summary": "All 8 items met: the list, adding and removing work, tests pass, no console errors."}.',
    inputSchema: {
      type: "object",
      properties: { summary: str("What was built and what shows that it's done, in a sentence or two.") },
      required: ["summary"],
    },
  },
];
/** The tools one chat is given. */
/** (And Archmarshal's own, own/tools.ts: its projects and chats, for every code chat; one that keeps going, where nobody
 *  is there to be asked, only gets the chats' tools that do its own work without asking.) */
const ownFor = (chat: Chat | null) =>
  chat?.loop ? ownMcpTools().filter((t) => unaskedChatTools.includes(t.name)) : ownMcpTools();
// (A name Archmarshal's own tools have too, models_list, is theirs: it isn't listed twice. A chat that keeps going
// gets only its own few of those, so there the one here stays.)
const toolsOf = (chat: Chat | null) => {
  const own = ownFor(chat),
    has = new Set(own.map((t) => t.name));
  return [
    ...(chat?.project ? TOOLS.filter((t) => !has.has(t.name)) : []),
    ...BROWSER_TOOLS,
    ...(chat?.loop ? LOOP_TOOLS : []),
    ...own,
  ];
};

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
/** No call to the browser takes longer than this (each of its steps has its own limit besides). */
const late = <T>(work: Promise<T>, ms = 75_000): Promise<T> =>
  Promise.race([
    work,
    new Promise<T>((_, fail) =>
      setTimeout(
        () => fail(new Refused("The browser took too long. Try again, or open the page anew with browser_open.")),
        ms,
      ).unref(),
    ),
  ]);

/** The browser's and the loop's tools. Null: not one of them. */
async function ownCall(t: Token, name: string, a: any): Promise<string | Content[] | null> {
  if (name.startsWith("browser_")) {
    try {
      if (name === "browser_open") return await late(browser.open(t.chatId, String(a?.url || "")));
      if (name === "browser_click")
        return await late(browser.click(t.chatId, { text: a?.text, selector: a?.selector }));
      if (name === "browser_type")
        return await late(browser.type(t.chatId, { selector: a?.selector, text: a?.text, enter: a?.enter === true }));
      if (name === "browser_scroll") return await late(browser.scroll(t.chatId, a?.to));
      if (name === "browser_text") return await late(browser.text(t.chatId));
      if (name === "browser_console") return await late(browser.consoleOf(t.chatId));
      if (name === "browser_viewport") return await late(browser.viewport(t.chatId, a?.width, a?.height));
      if (name === "browser_inspect")
        return await late(browser.inspect(t.chatId, { selector: a?.selector, x: a?.x, y: a?.y, props: a?.props }));
      if (name === "browser_screenshot") {
        const shot = await late(browser.screenshot(t.chatId, a?.full === true));
        // (Kept for the round, and for the step in the chat to show: served at /api/loop/<chat>/shot/<name>.)
        let kept = "";
        try {
          kept = loopShot(
            t.chatId,
            shot.png,
            `${shot.title || shot.url}${a?.full === true ? " (the whole page)" : ""}`,
          );
        } catch {
          /* shown to the model all the same */
        }
        const data = shot.image.toString("base64");
        // (Handed over first, and the answer held back a moment: the harness takes in what waits for the model when a
        // tool has answered, so the picture is there by then and reaches the model together with this answer.)
        if (t.apart) {
          t.apart({ name: kept || "the picture", data, type: shot.type });
          await new Promise((r) => setTimeout(r, 400));
        }
        return [
          {
            type: "text",
            text: `A picture of ${shot.title ? `“${shot.title}” ` : ""}(${shot.url}): ${shot.note}.${kept ? ` (kept as ${kept})` : ""}${t.apart ? " The picture itself comes with this answer, as a message from the app." : ""}`,
          },
          ...(t.apart ? [] : [{ type: "image" as const, data, mimeType: shot.type }]),
          ...(shot.look
            ? [
                {
                  type: "text" as const,
                  text: `Measured on the page (this holds whether or not you can see the picture):\n${shot.look}`,
                },
              ]
            : []),
        ];
      }
    } catch (e) {
      if (e instanceof browser.BrowserSays || e instanceof Refused) throw new Refused(e.message);
      // (Not something the model did: said so, so it doesn't go after the browser itself.)
      throw new Refused(
        `The browser couldn't do that: ${(e as Error).message}. That's on Archmarshal's side, not in your page. Open the page anew with browser_open; if that fails as well, don't try again and don't end browser processes: check your work another way (curl, the build, the tests) and tell the user.`,
      );
    }
    return null;
  }
  if (name.startsWith("loop_")) {
    if (!loopListText(t.chatId) && !readChat(t.chatId)?.loop)
      throw new Refused("This chat isn't in Keep going: there is no checklist to note anything on.");
    if (name === "loop_note") {
      const text = String(a?.text || "").trim();
      if (!text) throw new Refused("Say what to note (text).");
      loopNote(t.chatId, a?.kind === "question" ? "question" : "assumption", text);
      return `Noted${a?.kind === "question" ? " for the person to answer at the end" : ""}. Go on with the work; don't wait for an answer.`;
    }
    if (name === "loop_item") {
      const done = a?.done === true || a?.done === "true",
        item = loopItem(t.chatId, String(a?.id ?? "").trim(), done, String(a?.evidence || ""));
      if (item === null)
        throw new Refused(
          `There is no item "${String(a?.id ?? "").slice(0, 40)}" on the checklist. The list:\n${loopListText(t.chatId) || "(empty)"}`,
        );
      return `Noted for “${item}”: you say it's ${done ? "met" : "not met yet"}. The checks and the judge decide after this round.\n\nThe checklist now:\n${loopListText(t.chatId)}`;
    }
    if (name === "loop_done") {
      loopSaysDone(t.chatId, String(a?.summary || ""));
      return "Noted: you say everything is met. End your turn now with one or two sentences on what you did; the checks and the judge look next.";
    }
    return null;
  }
  return null;
}

/** A tool's answer that says it couldn't (the model reads it and goes on). */
class Refused extends Error {}

async function call(t: Token, name: string, a: any, useId = ""): Promise<string | Content[]> {
  // Archmarshal's own tools: what changes something asks the person in this call's step (harness.askStep); in Keep
  // going nobody is asked, and only what needs no asking is done.
  const loop = !!readChat(t.chatId)?.loop;
  if (isOwnMcp(name) && (!loop || unaskedChatTools.includes(name))) {
    try {
      return await ownMcpCall(
        t.chatId,
        name,
        a && typeof a === "object" ? a : {},
        loop ? undefined : (question) => askStep(t.chatId, name, useId, question),
        t.stop.signal,
      );
    } catch (e) {
      throw new Refused(e instanceof OwnRefused ? e.message : `That didn't work: ${(e as Error).message}`);
    }
  }
  if (name === "deep_research" && t.research) {
    const question = String(a?.question || "").trim(),
      research = t.research;
    if (!question) throw new Refused("Say what to research (question).");
    t.research = undefined;
    try {
      return await research(
        question.slice(0, 6000),
        String(a?.context || "")
          .trim()
          .slice(0, 6000),
      );
    } catch (e) {
      throw new Refused(
        `The research came to nothing: ${(e as Error).message} Don't try it again: tell the user, and answer what you can from the project, saying what is from memory.`,
      );
    }
  }
  const own = await ownCall(t, name, a);
  if (own !== null) return own;
  if (!readChat(t.chatId)?.project) throw new Refused("This chat isn't part of a project (any more).");
  if (name === "models_list") {
    const list = (await listModels()).models;
    // (Only the ones a chat of a project can work with: the others would only be noise to read.)
    const can = list.filter((m) => m.code);
    return `${can.map((m) => `- ${m.id}: ${m.name} (${m.provider}${m.local ? ", on this computer" : m.place === "network" ? ", on another computer of the user's" : ""})`).join("\n") || "No model here can work in a folder."}${list.length > can.length ? `\n(${list.length - can.length} more models are set up that can't work in a folder: not for chat_start.)` : ""}`;
  }
  throw new Refused(`There is no tool ${name}.`);
}

// ---- The line ----------------------------------------------------------------------------------------------------------

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 4e6) {
        reject(new Error("Too big"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch {
        reject(new Error("Not JSON"));
      }
    });
    req.on("error", reject);
  });
}

/** /mcp/<token>. False: not one of them. */
export async function handleMcp(req: http.IncomingMessage, res: http.ServerResponse, p: string): Promise<boolean> {
  const t = tokens.get(p.slice("/mcp/".length).split("/")[0]);
  if (!t) return false;
  const json = (status: number, b?: unknown) => {
    res
      .writeHead(status, b === undefined ? {} : { "Content-Type": "application/json" })
      .end(b === undefined ? undefined : JSON.stringify(b));
  };
  // (No stream of the server's own, and no session to end.)
  if (req.method === "GET") {
    res.writeHead(405, { Allow: "POST" }).end();
    return true;
  }
  if (req.method === "DELETE") {
    json(200, {});
    return true;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" }).end();
    return true;
  }
  let msg: any;
  try {
    msg = await readBody(req);
  } catch {
    json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return true;
  }
  // (Several at once aren't sent by the harness; were they, each that asks is answered.)
  const list: any[] = Array.isArray(msg) ? msg : [msg],
    asks = list.filter((m) => m && m.id !== undefined && m.method);
  if (!asks.length) {
    json(202);
    return true;
  }
  const result = (m: any, r: unknown) => ({ jsonrpc: "2.0", id: m.id, result: r });
  const answer = async (m: any): Promise<object> => {
    if (m.method === "initialize") {
      const asked = String(m.params?.protocolVersion || "");
      return result(m, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: {} },
        serverInfo: {
          name: "archmarshal",
          title: "Archmarshal: a browser, and this project's chats",
          version: "1.1.0",
        },
        instructions: `A browser of your own for pages on this computer: open one (browser_open), take a picture of it (browser_screenshot), click and type (browser_click, browser_type), read it (browser_text) and its console (browser_console), ask how something looks exactly (browser_inspect).${readChat(t.chatId)?.project ? " The other chats of the user's project: see them (chats_list), message one (chat_send), start a new one as a worker (chat_start, with a model from models_list), read one's answer (chat_read)." : ""}${readChat(t.chatId)?.loop ? " Keep going: note what you assumed (loop_note), say which items are met (loop_item), and when all are (loop_done)." : ""} ${ownGuide("code")} The user sees every such call live.`,
      });
    }
    if (m.method === "ping") return result(m, {});
    if (m.method === "tools/list")
      return result(m, { tools: [...toolsOf(readChat(t.chatId)), ...(t.research ? [RESEARCH_TOOL] : [])] });
    if (m.method === "tools/call") {
      try {
        const said = await call(
          t,
          String(m.params?.name || ""),
          m.params?.arguments || {},
          String(m.params?._meta?.["claudecode/toolUseId"] || ""),
        );
        return result(m, { content: typeof said === "string" ? [{ type: "text", text: said }] : said });
      } catch (e) {
        return result(m, {
          content: [
            { type: "text", text: e instanceof Refused ? e.message : `That didn't work: ${(e as Error).message}` },
          ],
          isError: true,
        });
      }
    }
    return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
  };
  if (asks.length === 1 && asks[0].method === "tools/call") {
    // A call may wait for another chat for minutes: answered as a stream that is kept open, with its one message at the end.
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": working\n\n");
    const beat = setInterval(() => {
      try {
        res.write(": still working\n\n");
      } catch {
        /* gone */
      }
    }, 15_000);
    try {
      res.write(`event: message\ndata: ${JSON.stringify(await answer(asks[0]))}\n\n`);
    } finally {
      clearInterval(beat);
      res.end();
    }
    return true;
  }
  const answers = await Promise.all(asks.map(answer));
  json(200, Array.isArray(msg) ? answers : answers[0]);
  return true;
}
