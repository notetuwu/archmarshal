// The conversation's tools with the rarely needed ones tucked into a list (tools_show, tools_use), so a spoken answer
// waits less on reading them.
import type { LiveApp, LiveTool } from "../apps/app";
import { str } from "./app";

/** Archmarshal's own tools the conversation has at hand; the others are in the list (tuck). */
const AT_HAND = new Set([
  "go_to",
  "terminal_run",
  "screen_look",
  "chats_list",
  "chat_read",
  "chat_send",
  "chat_stop",
  "projects_list",
  "settings_read",
  "setting_change",
  "change_confirm",
]);
/** An app whose tools' descriptions are longer than this (in characters) has them in the list. */
const BIG_APP = 8000;
const sizeOf = (t: LiveTool) => t.name.length + t.description.length + JSON.stringify(t.parameters).length;

/** The conversation's tools, with the ones it rarely needs kept as a list of names: what the model reads before its
 *  first word is most of what a spoken answer waits for (93 tools were 27,000 tokens on 2026-12-14, 13 s of reading, the
 *  trip planner's half of it). Nothing is taken away: `tools_show` tells how a listed tool is called, and `tools_use`
 *  calls it (chat.ts takes it for a call of that tool itself, so it's shown, asked and answered as ever). The answer
 *  of tools_show is added at the end, where adding costs little; the tools given never change because of it. */
export function tuck(apps: LiveApp[]): LiveApp[] {
  const listed: { app: LiveApp; tools: LiveTool[] }[] = [];
  const out = apps.map((a) => {
    const shown = a.tools.filter((t) => !t.hidden);
    const away =
      a.id === "archmarshal"
        ? shown.filter((t) => !AT_HAND.has(t.name))
        : a.id === "skills" || (a.id !== "tasks" && shown.reduce((n, t) => n + sizeOf(t), 0) > BIG_APP)
          ? shown
          : [];
    if (!away.length) return a;
    listed.push({ app: a, tools: away });
    return { ...a, tools: a.tools.map((t) => (away.includes(t) ? { ...t, listed: true } : t)) };
  });
  if (!listed.length) return out;
  const all = listed.flatMap((l) => l.tools),
    first = (t: LiveTool) =>
      t.description
        .split(/(?<=[.:;])\s|\n/)[0]
        .replace(/[.:;]$/, "")
        .slice(0, 70);
  const tool = (
    name: string,
    label: string,
    description: string,
    parameters: object,
    run: LiveTool["run"],
  ): LiveTool => ({ name, label, description, parameters, hidden: false, saying: "One moment", run });
  const tools = [
    tool(
      "tools_show",
      "Looking up a tool",
      `Tells how tools of this list are called, before you use them with tools_use. You have all of these, too: never say you can't do something that is in here.\n${listed.map((l) => `${l.app.name}:\n${l.tools.map((t) => `- ${t.name}: ${first(t)}`).join("\n")}`).join("\n")}`,
      {
        type: "object",
        properties: { tools: { type: "array", items: { type: "string" }, description: "The names, one to four." } },
        required: ["tools"],
      },
      async (a) => {
        const names = (Array.isArray(a.tools) ? a.tools : String(a.tools || "").split(/[\s,]+/))
            .map(String)
            .slice(0, 4),
          hit = names.map((n) => all.find((t) => t.name === n)).filter((t): t is LiveTool => !!t);
        if (!hit.length) throw new Error("None of those is in the list. Take the names as they stand there.");
        return {
          text: `${hit.map((t) => `${t.name}: ${t.description}\nArguments (JSON Schema): ${JSON.stringify(t.parameters)}`).join("\n\n")}\n\nCall one with tools_use: its name as tool, its arguments as args.`,
        };
      },
    ),
    tool(
      "tools_use",
      "Using a tool",
      "Calls a tool of the list of tools_show. Look up how it's called first (tools_show), unless you did so earlier in this conversation.",
      {
        type: "object",
        properties: {
          tool: str("Its name."),
          args: { type: "object", description: "Its arguments, as tools_show told them." },
        },
        required: ["tool"],
      },
      async () => {
        throw new Error("Say which tool (tool): a name from the list of tools_show.");
      },
    ),
  ];
  return [
    ...out,
    {
      ...out[0],
      id: "tools",
      name: "More tools",
      description: "The tools used less often",
      icon: "wrench",
      guide: "",
      tools,
    },
  ];
}
