// A review of the changes by a model: what Commit would commit, shown with numbered lines; it answers what's wrong.
import path from "node:path";
import { askModel, findModel } from "../../ai";
import { readSettings } from "../../store";
import { keptAway } from "../ask";
import type { GitReview } from "../../../src/code/git-types";
import { Bad, git } from "./run";
import { fileStart } from "./file-start";
import { why } from "./said";
import { repoOf } from "./repo";
import { status } from "./status";
import { lf } from "./blame";
import { numbered, findingsOf } from "./review-parse";

// ---- A review of the changes, by a model ------------------------------------------------------------------------------

/** What's shown to the model at most (characters of the numbered diff); files past it are left out whole. */
const MAX_REVIEW = 60_000,
  MAX_REVIEW_NEW = 12_000;
/** The reviews under way, by the page's id: stopping one ends the model's answer. */
export const reviews = new Map<string, AbortController>();

const REVIEW_SYSTEM = `You review code changes before they are committed, as a careful senior engineer would. Look for real problems: bugs, wrong logic, crashes, unhandled errors, security holes, data loss, race conditions, broken edge cases, leftover debugging code, and clear mistakes in names or text. Don't comment on style or formatting, don't praise, and don't describe what the change does.

Each line of the changes starts with its line number in the new version of the file (blank for a removed line), then "+" for an added line, "-" for a removed one, or a space for an unchanged one.

Answer with JSON only: no code fence, no words before or after it. Exactly this form:
{"findings":[{"file":"src/app.ts","line":12,"severity":"high","issue":"What is wrong and why, in one or two sentences."}]}
"file" is the file's path exactly as given after "File:". "line" is the line number in the new version where the problem is. "severity" is "high" (it will break something or lose data), "medium" (it is wrong in some cases) or "low" (worth a second look). Report each problem once, most serious first, at most 20. With nothing worth reporting, answer {"findings":[]}.`;

/** Has a model review what Commit would commit now (what's staged; with nothing staged, every change): it's shown
 *  the diff with the new lines numbered, and answers in JSON with the file, the line, how serious, and what's wrong.
 *  The model is the one the page names, else the one new chats start with. Files the project keeps from the model
 *  are left out; a diff too big is cut (whole files), and the answer says which were left out. */
export async function review(root: string, b: any): Promise<GitReview> {
  const id = typeof b?.id === "string" ? b.id.slice(0, 80) : "";
  const asked = String(b?.model || "") || readSettings().ai.defaultModel || "";
  const found = findModel(asked);
  if (!found)
    throw new Bad(
      400,
      asked
        ? `${asked.slice(asked.indexOf("::") + 2)} isn't among the models here. Pick another for reviews in Settings → Code editor → Source control.`
        : "Pick a model for reviews first: Settings → Code editor → Source control (or a model new chats start with, in Settings → Chat).",
    );
  await repoOf(root);
  const st = await status(root),
    staged = st.staged.length > 0;
  const all = staged ? st.staged : st.changes;
  if (!all.length) throw new Bad(400, "There are no changes to review.");
  const shown = all.filter((f) => !keptAway(root, f.path)).slice(0, 400);
  if (!shown.length)
    throw new Bad(
      400,
      "Every changed file is kept from the model (the project's settings), so there's nothing it may look at.",
    );
  const tracked = shown.filter((f) => staged || f.x !== "U"),
    fresh = staged ? [] : shown.filter((f) => f.x === "U");
  const paths = tracked.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]));
  const diff = tracked.length
    ? await git(
        root,
        [
          "diff",
          ...(staged ? ["--cached"] : st.unborn ? [] : ["HEAD"]),
          "--relative",
          "--no-color",
          "--no-ext-diff",
          "-U3",
          "--",
          ...paths,
        ],
        { read: true, loose: true, timeout: 30_000 },
      )
    : null;
  if (diff && !diff.ok) throw why(diff, "Reading the changes");
  const parts = diff ? numbered(diff.out) : [];
  // (A file git doesn't know yet has no diff: all of it is new.)
  for (const f of fresh) {
    // (Only as much as is shown is read: up to 4 bytes a letter, and "\r\n" counted once. A folder, or gone: left out.)
    const got = await fileStart(path.join(root, f.path), 8 * MAX_REVIEW_NEW + 8000);
    let text = "";
    if (got && got.size < 2_000_000 && !got.bytes.subarray(0, 8000).includes(0))
      text = lf(got.bytes.toString("utf8")).slice(0, MAX_REVIEW_NEW);
    if (!text) continue;
    const lines = text.split("\n");
    parts.push({
      file: f.path,
      text: `File: ${f.path}\n(a new file)\n@@\n${lines.map((l, i) => `${String(i + 1).padStart(5)} +${l}`).join("\n")}${text.length >= MAX_REVIEW_NEW ? "\n(the rest of the file is left out)" : ""}`,
    });
  }
  if (!parts.length)
    throw new Bad(400, "None of the changes has text to review (only binary files, or files that are empty now).");
  let used = 0,
    cutChars = 0;
  const sent: typeof parts = [],
    left: string[] = [];
  for (const p of parts) {
    if (used + p.text.length <= MAX_REVIEW || !sent.length) {
      const t =
        p.text.length > MAX_REVIEW
          ? `${p.text.slice(0, MAX_REVIEW)}\n(the rest of this file's changes is left out)`
          : p.text;
      sent.push({ file: p.file, text: t });
      used += t.length;
      cutChars += Math.max(0, p.text.length - t.length);
    } else {
      left.push(p.file);
      cutChars += p.text.length;
    }
  }
  const ctrl = new AbortController();
  if (id) {
    reviews.get(id)?.abort();
    reviews.set(id, ctrl);
  }
  let answer;
  try {
    answer = await askModel({
      ...found,
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(300_000)]),
      tools: [],
      onText: () => {},
      onThinking: () => {},
      messages: [
        { role: "system", content: REVIEW_SYSTEM },
        {
          role: "user",
          content: `The ${staged ? "staged changes" : "changes"} to review:\n\n${sent.map((p) => p.text).join("\n\n")}${left.length ? `\n\n(${left.length} more changed file${left.length === 1 ? " is" : "s are"} not shown.)` : ""}\n\nAnswer with the JSON only.`,
        },
      ],
    });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (ctrl.signal.aborted) throw new Bad(499, "The review was stopped.");
    throw new Bad(
      502,
      /abort|timeout/i.test(msg)
        ? `${found.provider.name} took too long to answer. Try again, or pick another model.`
        : /fetch failed|ECONNREFUSED/i.test(msg)
          ? `${found.provider.name} isn't answering (is it running?).`
          : `The review didn't work: ${msg.slice(0, 300)}`,
    );
  } finally {
    if (id && reviews.get(id) === ctrl) reviews.delete(id);
  }
  const findings = findingsOf(answer.text);
  return {
    staged,
    model: found.model,
    files: sent.map((p) => p.file),
    findings,
    left,
    cutChars,
    keptAway: all.length - all.filter((f) => !keptAway(root, f.path)).length,
    ...(findings ? {} : { said: answer.text.trim().slice(0, 6000) }),
  };
}
