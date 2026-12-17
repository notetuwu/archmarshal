// What Claude Code is told for one answer: the tools in its system prompt (called in a small text block) and the
// conversation as one text.
import type { ModelMessage } from "../../shared/types";
import type { ToolDef } from "../ai";

export const OPEN = "<tool_call>",
  CLOSE = "</tool_call>";
export const toolGuide = (tools: ToolDef[]) => `

# Tools
You can call the tools below. To call one, write a block exactly like this, with the JSON on one line:
${OPEN}{"name": "tool_name", "args": {"key": "value"}}${CLOSE}
You may write a short sentence before it, and several blocks to call several tools at once. After the blocks, stop: the results come in the next message, and you go on from there. Never write a tool's result yourself, and never mention this format to the user. Without a block, your reply is the final answer.

${tools.map((t) => `## ${t.name}\n${t.description}\nArguments (JSON Schema): ${JSON.stringify(t.parameters)}`).join("\n\n")}`;

/** The conversation as one text for the CLI (it takes a prompt, not a list of messages). */
export function transcript(messages: ModelMessage[]): string {
  if (messages.length === 1 && messages[0].role === "user") return messages[0].content;
  const said = messages.map((m) =>
    m.role === "user"
      ? `[User]\n${m.content}${m.images?.length ? `\n(${m.images.length} picture${m.images.length === 1 ? "" : "s"} attached${m === messages.at(-1) ? "" : ", no longer shown"})` : ""}`
      : m.role === "tool"
        ? `[Result of ${m.toolName || "the tool"}]\n${m.content}`
        : `[Assistant]\n${m.content}${(m.toolCalls || []).map((c) => `\n${OPEN}${JSON.stringify({ name: c.name, args: c.args })}${CLOSE}`).join("")}`,
  );
  return `The conversation so far:\n\n${said.join("\n\n")}\n\nWrite the assistant's next reply.`;
}
