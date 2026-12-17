// What one tool call of the model does: the tool run (asking first when it must), its step shown, its result kept.
import type { Part, Picture } from "../../shared/types";
import type { LiveTool } from "../apps/app";
import { waitForOk } from "../own/ask";
import { toPage } from "../runs";
import { contextFor } from "./action";
import type { Turn } from "./types";

/** What's said aloud for a tool the model called without a word first: the tool's own saying, else its label. */
function sayingOf(tool: LiveTool, args: Record<string, unknown>): string {
  const s = (
    (typeof tool.saying === "function" ? tool.saying(args && typeof args === "object" ? args : {}) : tool.saying) ||
    tool.label ||
    tool.name.replace(/_/g, " ")
  )
    .replace(/[.…\s]+$/, "")
    .trim();
  return s ? `${s[0].toUpperCase()}${s.slice(1)}.` : "";
}

/** Runs one call of the model's and keeps its result in the history; the pictures it gave, if any. */
export async function runToolCall(
  t: Turn,
  call: { id: string; name: string; args: Record<string, unknown> },
): Promise<Picture[] | undefined> {
  const { chat, found, signal, send, save, parts, talk, req, listed, failed } = t;
  let pictures: Picture[] | undefined;
  // (A listed tool, called through tools_use or by its own name: from here on it's that tool's call.)
  const given = call.name;
  if (call.name === "tools_use" && listed.some((t) => t.name === call.args.tool)) {
    let args: unknown = call.args.args;
    if (typeof args === "string")
      try {
        args = JSON.parse(args);
      } catch {
        /* the tool says what it needs */
      }
    call = {
      ...call,
      name: String(call.args.tool),
      args: args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {},
    };
  }
  const tool =
      t.tools.find((x) => x.name === call.name) ||
      (t.tools.length ? listed.find((x) => x.name === call.name) : undefined),
    app = t.apps.find((a) => a.tools.some((x) => x.name === call.name));
  const part: Extract<Part, { type: "tool" }> = {
    type: "tool",
    id: call.id,
    app: app?.id || "",
    name: call.name,
    label: tool?.label || call.name,
    status: "running",
  };
  // In conversation mode the person hears a word before any tool runs: the model's own sentence before it, else
  // one made from the tool ("Opening Finance."), which the page says (voice/Talk.tsx).
  const before = parts.filter((p) => p.type !== "thinking").at(-1);
  if (talk && tool && !(before?.type === "text" && before.text.trim())) part.say = sayingOf(tool, call.args);
  parts.push(part);
  send({ type: "tool", part });
  let result: string;
  try {
    if (!tool) throw new Error(`There is no tool called ${call.name}.`);
    // (One of Archmarshal's own tools that changes something asks first: the part waits for Allow or Deny.)
    const ask = async (question: string) => {
      part.status = "asking";
      part.ask = question;
      send({ type: "tool", part });
      save();
      const yes = await waitForOk(chat.id, part.id, signal);
      part.status = "running";
      delete part.ask;
      send({ type: "tool", part });
      save();
      return yes;
    };
    const out = await tool.run(call.args, {
      ...contextFor(chat, app, found, req.screen),
      signal,
      status: (note) => {
        part.note = note;
        send({ type: "tool", part });
      },
      ask,
    });
    part.status = "done";
    delete part.note;
    if (out.card) part.card = out.card;
    if (out.made) part.made = out.made;
    if (out.pictures) {
      part.shots = out.pictures;
      pictures = out.pictures;
    }
    result = out.text;
    // An app's tool shows its page: only in a turn that is the person's own message (not news of a task, a message
    // from another chat or Keep going), and only to the window that follows this turn (runs.ts, toPage).
    if (out.open !== undefined && app && (app.page || app.id === "mail")) {
      const shown = !req.from && toPage(chat.id, { type: "go", to: { kind: "app", id: app.id, target: out.open } }) > 0;
      result += shown ? `\n(${app.name}'s page is shown to the user now, with this.)` : "";
    }
  } catch (e) {
    if (signal.aborted) throw e;
    part.status = "error";
    part.note = (e as Error).message;
    const times = (failed.get(call.name) || 0) + 1,
      all = [...failed.values()].reduce((n, x) => n + x, 0) + 1;
    failed.set(call.name, times);
    result = `The tool failed: ${(e as Error).message}${times >= 2 ? "\nIt failed again. Do not call it another time: tell the user in a sentence what went wrong and what they can do." : ""}`;
    // Still at it: no more tools this turn, so the next thing it writes is the answer.
    if (times >= 3 || all >= 4) t.tools = [];
  }
  send({ type: "tool", part });
  chat.history.push({ role: "tool", content: result, toolCallId: call.id, toolName: given });
  save();
  return pictures;
}
