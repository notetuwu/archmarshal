// A message for the commit, written by a model after this repository's own commits.
import path from "node:path";
import { askModel, findModel } from "../../ai";
import { keptAway } from "../ask";
import { fileStart } from "./file-start";
import { Bad, git } from "./run";
import { repoOf } from "./repo";
import { status } from "./status";

// ---- A message for the commit, written by a model ---------------------------------------------------------------------

/** What's taken of the changes for the model, at most (characters): all of the diff, and of each new file. */
const MAX_DIFF = 28_000,
  MAX_NEW = 2500;

/** How a commit message is written, after this repository's own commits (the examples are its real ones, without
 *  their trailers). Small models follow the examples more than the rules, so the form is shown as much as said. */
const MESSAGE_STYLE = `You write git commit messages. Answer with the message and nothing else: no code fence, no quotes, no words before or after it.

The first line is the subject: one plain sentence, sentence case, no prefix ("feat:", "fix:" and the like), no trailing period, and not the imperative. It says what changed or what the person now gets, often naming the area first ("The editor gets Go to a file, breadcrumbs, …"). Its length follows the change — many subjects run well past 70 characters — and a colon may split the summary from the detail ("Models on your other computers can be used: add a machine …").

The body comes only when the change needs explaining: a blank line after the subject, then plain prose or "- " bullets in the same voice, sometimes an "Also:" or "Also fixed:" paragraph. No markdown headings, no praise, no "this commit …" preamble, no sign-off. Plain, user-facing words, no jargon. Describe only what the changes show. A release commit has the subject alone. Write in the same language and form as the repository's recent messages.

Messages of this repository, as examples:

Menus stay inside the window and never scroll the page sideways

Voice input is a download: nothing of it comes with the app, which is half the size

Whisper and Parakeet are both downloads in Settings → Voice input, and the first one brings the engine they run on (onnxruntime and transformers.js, about 33 MB), a file of its own in each release; removing the last model removes the engine too. Whisper loads only the files downloaded there and no longer fetches itself on the first press of the microphone, which now says where to set voice input up. The Windows download goes from 79 MB to 35 MB.

Also fixed: stopping before the speech model had loaded could give no text at all.

Models on your other computers can be used: add a machine on your network that runs Ollama, llama.cpp or LM Studio, and its models are in every model menu as your own, not as online ones

Release notes people can read: one line per change, a written summary where the commits say too much

The first release listed every commit since the start with its whole message. Now each change is its subject alone, the loop's rounds and to-do notes are left out, and docs/release-notes/<version>.md replaces a version's commits (written for 0.1.0). Changing such a file rewrites that release's page by itself.`;

/** What the model's answer left of the message: without a code fence or quotes around it and without the label it
 *  sometimes adds ("Message:"), without a leading line of preamble ("Here is the commit message:") and without
 *  chatter after the message ("Let me know if you want it shorter"). Defensive, but it never eats a subject with
 *  its body: only whole lines that can't be part of a message are dropped. */
function cleanMessage(raw: string): string {
  let text = raw.trim();
  // (Words after the message — the answer's tail, not part of it. Only lines that are plainly chatter go, from the
  //  end until the last line of the message; a body line, however it starts, is left alone. It goes before the
  //  preamble is stripped, so "Sure! …\n<message>\nLet me know …" still shows its first line is the preamble.)
  const lines = text.split(/\r?\n/);
  while (
    lines.length > 1 &&
    (/^\s*$/.test(lines[lines.length - 1]) ||
      /^(let me know|i hope\b|hope this\b|hope you\b|hope it\b|feel free\b|explanation:|that'?s the commit|that is the commit|the message above|should you want)/i.test(
        lines[lines.length - 1],
      ))
  )
    lines.pop();
  text = lines.join("\n").trim();
  // (A code fence around it, closed or not: the first fence line and the last one go, what's between stays.)
  if (/^```/.test(text)) {
    text = text
      .replace(/^```[^\n]*\r?\n?/, "")
      .replace(/\r?\n?```\s*$/, "")
      .trim();
  }
  // (A line before the message: "Here is the commit message:", "Sure, here you go:", "Below is the message".)
  text = text
    .replace(
      /^(here'?s\b|here is\b|sure[!.,]?\b|certainly[!.,]?\b|of course[!.,]?\b|below is\b|the commit message is\b|the following is\b|the message is\b)[^\n]*\r?\n+/i,
      "",
    )
    .trim();
  // (The label the model puts in front: "Commit message:", "message:", "Subject:".)
  text = text.replace(/^(commit message|message|subject)\s*:\s*/i, "").trim();
  // (The whole message in quotes.)
  text = text.replace(/^"([\s\S]*)"$/, "$1").trim();
  return text;
}

/** A message for what Commit would commit now (what's staged; with nothing staged, every change), written by the
 *  model the page names from the changes themselves and in the way of the repository's last messages. Files the
 *  project keeps from the model are left out of what it's shown. */
export async function message(root: string, b: any): Promise<{ message: string }> {
  const found = findModel(String(b?.model || ""));
  if (!found) throw new Bad(400, "Pick a model first (the one the chat uses writes the message).");
  await repoOf(root);
  const st = await status(root),
    staged = st.staged.length > 0;
  const all = staged ? st.staged : st.changes,
    shown = all.filter((f) => !keptAway(root, f.path)).slice(0, 300);
  if (!all.length) throw new Bad(400, "There are no changes to write a message for.");
  if (!shown.length)
    throw new Bad(
      400,
      "Every changed file is kept from the model (the project's settings), so it has nothing to go by.",
    );
  const tracked = shown.filter((f) => staged || f.x !== "U"),
    fresh = staged ? [] : shown.filter((f) => f.x === "U");
  const diffArgs = [
    "diff",
    ...(staged ? ["--cached"] : st.unborn ? [] : ["HEAD"]),
    "--no-color",
    "--no-ext-diff",
    "-U2",
  ];
  const paths = tracked.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]));
  const stat = tracked.length
    ? (await git(root, [...diffArgs, "--stat=100", "--", ...paths], { read: true, loose: true })).out.trim()
    : "";
  let diff = tracked.length ? (await git(root, [...diffArgs, "--", ...paths], { read: true, loose: true })).out : "";
  if (diff.length > MAX_DIFF)
    diff = `${diff.slice(0, MAX_DIFF)}\n… (the rest of the diff is left out: ${(diff.length - MAX_DIFF).toLocaleString("en")} more characters)`;
  // (A file git doesn't know yet has no diff: its start is shown instead.)
  const added = await Promise.all(
    fresh.slice(0, 12).map(async (f) => {
      // (Only as much as is shown is read: up to 4 bytes a letter. A folder, or gone: named only.)
      const got = await fileStart(path.join(root, f.path), 4 * MAX_NEW + 4000);
      let text = "";
      if (got && got.size < 400_000 && !got.bytes.subarray(0, 4000).includes(0))
        text = got.bytes.toString("utf8").slice(0, MAX_NEW);
      return `New file ${f.path}${text ? `:\n${text}${text.length >= MAX_NEW ? "\n…" : ""}` : ""}`;
    }),
  );
  const before = (await git(root, ["log", "-8", "--format=%s"], { read: true, loose: true })).out.trim();
  const left = all.length - shown.length;
  const answer = await askModel({
    ...found,
    signal: AbortSignal.timeout(150_000),
    tools: [],
    onText: () => {},
    onThinking: () => {},
    messages: [
      { role: "system", content: MESSAGE_STYLE },
      {
        role: "user",
        content: `${before ? `The repository's most recent commit messages:\n${before}\n\n` : ""}${stat ? `What changed:\n${stat}\n\n` : ""}${fresh.length ? `New files: ${fresh.map((f) => f.path).join(", ")}\n\n` : ""}${left > 0 ? `(${left} more changed file${left === 1 ? " is" : "s are"} not shown to you.)\n\n` : ""}${diff ? `The changes:\n${diff}\n\n` : ""}${added.join("\n\n")}\n\nWrite the commit message.`,
      },
    ],
  });
  const text = cleanMessage(answer.text);
  if (!text) throw new Bad(502, "The model wrote nothing. Try again, or pick another model.");
  return { message: text.slice(0, 4000) };
}
