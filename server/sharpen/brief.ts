// The brief Sharpen asks for (its system prompt), and the model's answer cleaned into it, with the workers' rule.
import { asksSwarm } from "../code/swarm-words";

/** The rule a brief that splits the work among workers carries, so none of them works without the shared rules. */
export const WORKER_RULE = "Every worker brief repeats the shared rules (UI kit, paths, conventions).";

export const SYSTEM = `You turn a rough message to a coding assistant into a clear brief, for its writer to look over, change and send. Write in the language the message is written in. Output only the rewritten message: no preamble, no explanation, no headings, no code fence.

You are given what is known about where it will be worked on (the project's folder, its instruction files such as CLAUDE.md and AGENTS.md, its top-level files) and about the projects, folders and paths the message names, as they are on this computer. Use them to make the brief concrete: name the real project, folder and files instead of "the app", and turn a vague pointer into the exact step its instruction files ask for (for instance, instead of "reuse components from archmarshal where possible": "Read archmarshal/docs/ui.md first. Copy archmarshal/kit/kit.css to src/kit.css unchanged."). Only name files and folders that appear in what you are given; never invent one.

Its shape, each part after the goal begun with a short bold label (the labels too in the message's language; in English **Steps:**, **Constraints:**, **Done when:**, **Open questions:**):
1. The goal in one sentence, as plain text (no title above it, no label before it).
2. **Steps:** a short numbered list of what to do first, in order. Every soft phrase of the message ("where possible", "if you can", "ideally", "maybe", "like X does", "reuse …") becomes a concrete step that names what to read, copy or follow, and ends with "unless there's a reason not to; then say why" (a default, not a hard rule: the writer may want something new). Rules of the instruction files that bear on this ask belong here too. Leave Steps out when there is nothing to turn into a step.
3. **Constraints:** what is known from the message and the facts; never narrow what was asked.
4. **Done when:** a check list of 3 to 6 points, each one checkable, derived from the ask and the steps.
5. At the very end, **Open questions:** at most 3 questions you could not answer yourself, as a short list the writer can delete. Leave it out when there are none.

At most 300 words in all. Never invent a requirement the message doesn't imply: when you are unsure, make it a question. If the message is already clear and short and names nothing to look up, return it nearly unchanged.`;

/** The model's answer as the brief: what some models put around it comes off; a brief that splits the work carries
 *  the workers' rule (put before what counts as finished when the model left it out). */
export function finishBrief(answer: string, text: string): string {
  // (A fence or a "Here is…" line around it, which some models add all the same, comes off.)
  let out = answer
    .trim()
    .replace(/^(here(’|')?s|here is|sure|okay|ok)[^\n]{0,80}:\s*\n+/i, "")
    .trim();
  out = out.replace(/^```[\w-]*\n([\s\S]*?)\n```$/, "$1").trim();
  // (And a title line, or a label before the goal.)
  out = out
    .replace(/^#+ [^\n]*\n+/, "")
    .replace(/^\*\*[^*\n]{1,20}:\*\*\s*(?=\S)/, "")
    .trim();
  if (out && asksSwarm(text) && !/worker brief|repeats the shared rules/i.test(out)) {
    // (At the end of the constraints, which the label after them ends; else before what counts as finished; else last.)
    const labels = [...out.matchAll(/\n(?=\*\*[^*\n]{1,30}:\*\*)/g)].map((m) => ({
      at: m.index!,
      name: out.slice(m.index! + 3, m.index! + 33),
    }));
    const rules = labels.findIndex((l) => /^(constraints|einschränkungen|vorgaben|rahmen)/i.test(l.name));
    const before = rules >= 0 ? labels[rules + 1] : labels.find((l) => /^(done when|fertig wenn)/i.test(l.name));
    out = before
      ? `${out.slice(0, before.at).trimEnd()}\n- ${WORKER_RULE}\n${out.slice(before.at)}`
      : rules >= 0
        ? `${out}\n- ${WORKER_RULE}`
        : `${out}\n\n${WORKER_RULE}`;
  }
  return out;
}
