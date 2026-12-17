// How full the harness's context is, from what it says of itself (get_context_usage), in this app's words.
import type { ContextPart, ContextUse } from "../../../shared/types";
import { OURS } from "./common";

/** The harness's own names for what fills the context, in this app's words. */
const PART_NAMES: Record<string, string> = {
  system_prompt: "Instructions",
  system_tools: "Claude Code's tools",
  mcp_tools: "The app's own tools",
  mcp_tools_deferred: "The app's own tools (read when needed)",
  memory_files: "Memory files",
  custom_agents: "Helpers' descriptions",
  skills: "Skills",
  messages: "The conversation",
};
const base = (p: string) => p.split(/[\\/]/).pop() || p;

/** What the harness says of its context (its `get_context_usage`, what its /context shows), as the page shows it: the
 *  budget is where it summarizes by itself. Null when it didn't say. */
export function contextOf(u: any): ContextUse | null {
  const cats: any[] = Array.isArray(u?.categories) ? u.categories : [],
    window = Number(u?.maxTokens) || 0;
  if (!window || !cats.length) return null;
  const n = (x: unknown) => Math.max(0, Math.round(Number(x) || 0));
  const kept = cats.filter((c) => c?.kind === "buffer").reduce((sum, c) => sum + n(c.tokens), 0);
  const budget =
    u.isAutoCompactEnabled !== false && n(u.autoCompactThreshold) > 0
      ? n(u.autoCompactThreshold)
      : Math.max(1, window - kept);
  const b = u.messageBreakdown || {};
  const parts: ContextPart[] = [];
  for (const c of cats) {
    if (c?.kind !== "used" || !n(c.tokens)) continue;
    const id = String(c.id || "");
    const said = n(b.userMessageTokens) + n(b.assistantMessageTokens) + n(b.toolCallTokens) + n(b.toolResultTokens);
    if (id === "messages" && said > 0 && said <= n(c.tokens)) {
      // The conversation, by what it's made of; what the tools returned, by tool.
      const byTool = (Array.isArray(b.toolCallsByType) ? b.toolCallsByType : [])
        .map((t: any) => ({
          name: String(t?.name || "").replace(OURS, ""),
          tokens: n(t?.callTokens) + n(t?.resultTokens),
        }))
        .filter((t: { name: string; tokens: number }) => t.name && t.tokens)
        .sort((x: { tokens: number }, y: { tokens: number }) => y.tokens - x.tokens)
        .slice(0, 8);
      // (What the harness itself puts between the messages: reminders, lists of what there is. Its copy of the
      // instructions is counted with those, not here.)
      const notes = (Array.isArray(b.attachmentsByType) ? b.attachmentsByType : [])
        .map((t: any) => ({ name: String(t?.name || "").replace(/_/g, " "), tokens: n(t?.tokens) }))
        .filter((t: { name: string; tokens: number }) => t.name && t.tokens && t.name !== "prompt snapshot")
        .slice(0, 8);
      const added = Math.min(
        notes.reduce((sum: number, t: { tokens: number }) => sum + t.tokens, 0),
        n(c.tokens) - said,
      );
      for (const [name, tokens, of] of [
        ["Your messages", n(b.userMessageTokens)],
        ["Answers", n(b.assistantMessageTokens)],
        ["Steps (commands, files read, what came back)", n(b.toolCallTokens) + n(b.toolResultTokens), byTool],
        ["Claude Code's notes to the model", added, notes],
        ["The rest of the conversation", n(c.tokens) - said - added],
      ] as [string, number, ContextPart["of"]?][])
        if (tokens) parts.push({ name, tokens, ...(of?.length ? { of } : {}) });
      continue;
    }
    const of =
      id === "memory_files" && Array.isArray(u.memoryFiles)
        ? u.memoryFiles
            .map((f: any) => ({ name: base(String(f?.path || "")), tokens: n(f?.tokens) }))
            .filter((f: { tokens: number }) => f.tokens)
        : id.startsWith("mcp_tools") && Array.isArray(u.mcpTools)
          ? u.mcpTools
              .map((t: any) => ({ name: String(t?.name || "").replace(OURS, ""), tokens: n(t?.tokens) }))
              .filter((t: { tokens: number }) => t.tokens)
              .slice(0, 12)
          : [];
    parts.push({
      name:
        PART_NAMES[id] ||
        (/^mcp.*instructions/i.test(String(c.name)) ? "How to use the app's tools" : String(c.name || id)),
      tokens: n(c.tokens),
      ...(of.length ? { of } : {}),
    });
  }
  return {
    used: n(u.totalTokens) || parts.reduce((sum, p) => sum + p.tokens, 0),
    budget,
    window,
    parts,
    harness: true,
  };
}
