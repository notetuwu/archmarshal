// A tool's result: its step is done, with what it gave back, what went wrong, what the harness says of it (where a
// read began, where an edit landed), and what the model was told for going round in circles.
import { takeMade } from "../../../own/ask";
import { cut, OURS, short } from "../common";
import { describe } from "../describe";
import { reportOf, resultText } from "../step-text";
import type { Turn } from "./state";
import { show } from "./talk";

/** A tool's result: its step is done. */
export const done = (t: Turn, block: any, extra: any) => {
  const { r, steps, began, inputs, nudged, scope } = t;
  const id = String(block.tool_use_id || ""),
    step = steps.get(id);
  if (!step) return;
  const text = resultText(block.content),
    ms = Date.now() - (began.get(id) || Date.now());
  if (step.kind === "question" || step.kind === "plan") {
    if (step.status !== "done") step.status = "denied";
    describe(step, r.folder, inputs.get(id), 0);
    step.ms = ms;
    show(t, step);
    r.save();
    return;
  }
  if (step.status !== "denied") {
    step.status = block.is_error ? "error" : "done";
    step.output = cut(text);
    // A helper: its report alone (without the harness's frame around it and its counts after it), and what it used.
    if (step.tool === "Task" || step.tool === "Agent") {
      const used = Number(/subagent_tokens:\s*(\d+)/.exec(text)?.[1] ?? extra?.totalTokens) || 0;
      if (used) step.tokens = used;
      if (!block.is_error) step.output = cut(reportOf(text));
    }
    // (Refused by the harness's own rules: a file the project keeps from the model.)
    if (block.is_error && /denied by your permission settings/i.test(text) && scope.hide.length) {
      step.status = "denied";
      step.note = "Private file";
    } else if (block.is_error && t.interrupted) step.note = "Stopped";
    else if (block.is_error)
      step.note = short(
        text
          .replace(/^Error:\s*/i, "")
          .split("\n")
          .find((l) => l.trim()) || "",
        200,
      );
    else delete step.note;
    // (Refused, or followed by a word, for going round in circles: said on the step.)
    const told = nudged.get(id);
    // (A step that failed keeps what went wrong before it.)
    if (told) {
      step.note =
        !told.deny && step.status === "error" && step.note
          ? `${step.note.replace(/[.\s]+$/, "")}. ${told.note}`
          : told.note;
      if (told.deny) {
        step.status = "denied";
        step.circled = true;
        delete step.output;
      }
    }
    // What the harness itself says of it: where a read began, where an edit landed.
    if (extra && typeof extra === "object") {
      if (step.kind === "read" && extra.file?.startLine > 0) step.line = extra.file.startLine;
      const hunk =
        (step.kind === "edit" || step.kind === "write") && Array.isArray(extra.structuredPatch)
          ? extra.structuredPatch[0]
          : null;
      if (hunk && Array.isArray(hunk.lines) && hunk.newStart > 0) {
        // (The first line that changed: after the lines of the hunk that only stand around it.)
        const first = hunk.lines.findIndex(
          (l: unknown) => typeof l === "string" && (l.startsWith("+") || l.startsWith("-")),
        );
        step.line = hunk.newStart + Math.max(0, first);
        if (step.kind === "write") {
          const all: string[] = extra.structuredPatch.flatMap((h: any) => (Array.isArray(h?.lines) ? h.lines : []));
          step.added = all.filter((l) => l.startsWith("+")).length;
          step.removed = all.filter((l) => l.startsWith("-")).length;
        }
      } else if (
        step.kind === "edit" &&
        typeof extra.originalFile === "string" &&
        typeof extra.oldString === "string" &&
        extra.oldString
      ) {
        const file = extra.originalFile.replace(/\r\n/g, "\n"),
          at = file.indexOf(extra.oldString.replace(/\r\n/g, "\n"));
        if (at >= 0) step.line = file.slice(0, at).split("\n").length;
      }
    }
    // The browser's picture: the name it was kept under, for the step to show. A ticked item: its own words.
    const kept = step.tool === `${OURS}browser_screenshot` ? /\(kept as ([\w-]+\.png)\)/.exec(text)?.[1] : undefined;
    if (kept) step.shot = kept;
    // What one of Archmarshal's own tools made (a project): the step offers to open it.
    const made =
      step.tool.startsWith(OURS) && !block.is_error ? takeMade(r.chat.id, step.tool.slice(OURS.length)) : undefined;
    if (made) step.made = made;
    const item = step.tool === `${OURS}loop_item` ? /^Noted for “(.+?)”: you say/.exec(text)?.[1] : undefined;
    if (item) inputs.set(id, { ...inputs.get(id), _item: item });
    const input =
      step.kind === "read" && extra?.file?.numLines > 0 && extra.file.totalLines > extra.file.numLines
        ? { ...inputs.get(id), offset: extra.file.startLine, limit: extra.file.numLines }
        : null;
    describe(step, r.folder, input || inputs.get(id), 2);
  }
  step.ms = ms;
  show(t, step);
  r.save();
};
