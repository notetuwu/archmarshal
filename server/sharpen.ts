// Sharpen: a rough message made into a clear ask, for the person to edit before sending. One call to the model, which
// is told what the folder is (its name, and what its package.json or its top says), so "the app" becomes the app.
import fs from "node:fs";
import path from "node:path";
import { askModel, findModel } from "./ai";
import { readProject } from "./projects";

/** What a folder is, cheaply and in a few lines: its name, its package.json's name, scripts and main dependencies, or
 *  else the files at its top. "" when it isn't there. `name`: what it's called, when that isn't the folder's own name
 *  (a chat's separate copy of a project). */
export function folderFacts(folder: string, name = ""): string {
  let names: fs.Dirent[];
  try { names = fs.readdirSync(folder, { withFileTypes: true }); } catch { return ""; }
  const lines = [`Folder: ${name || path.basename(folder) || folder}`];
  let pkg: any = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")); } catch { /* none, or not JSON */ }
  if (pkg && typeof pkg === "object") {
    const scripts = Object.keys(pkg.scripts || {}).slice(0, 12), deps = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})].slice(0, 14);
    lines.push(`package.json: ${typeof pkg.name === "string" ? `"${pkg.name}"` : "unnamed"}${typeof pkg.description === "string" && pkg.description ? ` (${pkg.description.slice(0, 140)})` : ""}`);
    if (scripts.length) lines.push(`Scripts: ${scripts.join(", ")}`);
    if (deps.length) lines.push(`Uses: ${deps.join(", ")}`);
  }
  const top = names.filter((n) => !/^(\.git|node_modules|dist|build|\.next|target|__pycache__|\.venv)$/.test(n.name)).map((n) => (n.isDirectory() ? `${n.name}/` : n.name)).sort();
  lines.push(top.length ? `At its top: ${top.slice(0, 30).join(", ")}${top.length > 30 ? ", …" : ""}` : "It is empty.");
  return lines.join("\n").slice(0, 900);
}

const SYSTEM = `You turn a rough message to a coding assistant into a clear ask, for its writer to look over and send. Write in the language the message is written in. Output only the rewritten message: no preamble, no explanation, no headings, no code fence.

Its shape: first the goal in one sentence, as plain text (no title above it, no label before it). Then, each begun with a short bold label (the labels too in the message's language; in English they would be **Constraints:**, **Done when:**, **Open questions:**):
- the constraints that are known, from the message and from the facts about the folder (name the app or project concretely instead of "the app"); never narrow what was asked;
- what counts as finished: 3 to 6 points that can each be checked;
- at the very end, at most 3 questions you could not answer yourself, as a short list the writer can delete. Leave this part out when there are none.

At most 180 words in all. Never invent a requirement the message doesn't imply: when you are unsure, make it a question. If the message is already clear and short, return it nearly unchanged.`;

/** POST /api/sharpen {text, model, folder?, project?} → {text}: the goal in a sentence, the constraints, what counts as
 *  finished, and the questions it couldn't answer itself; in the person's own language. */
export async function sharpen(b: any): Promise<{ text: string }> {
  const text = String(b?.text || "").trim().slice(0, 20_000);
  if (!text) throw new Error("There is nothing to sharpen yet: write what you want first.");
  const found = findModel(String(b?.model || ""));
  if (!found) throw new Error("Pick a model first: Sharpen asks it to rewrite your message.");
  const project = typeof b?.project === "string" ? readProject(b.project) : null;
  const folder = typeof b?.folder === "string" && path.isAbsolute(b.folder) ? b.folder : project?.folder || "";
  const facts = folder ? folderFacts(folder) : "";
  let answer;
  try {
    answer = await askModel({
      ...found, tools: [], signal: AbortSignal.timeout(180_000), onText: () => {}, onThinking: () => {},
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `${facts || project ? `What is known about where it will be worked on:\n${project ? `Project: ${project.name}\n` : ""}${facts}\n\n` : ""}The message:\n\n${text}` },
      ],
    });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    throw new Error(/abort|timeout/i.test(msg) ? `${found.provider.name} took too long to answer. Try again, or pick another model.` : /fetch failed|ECONNREFUSED/i.test(msg) ? `${found.provider.name} isn't answering (is it running?).` : `It couldn't be sharpened: ${msg.slice(0, 300)}`);
  }
  // (A fence or a "Here is…" line around it, which some models add all the same, comes off.)
  let out = answer.text.trim().replace(/^```[\w-]*\n([\s\S]*?)\n```$/, "$1").trim();
  out = out.replace(/^(here(’|')?s|here is|sure|okay|ok)[^\n]{0,80}:\s*\n+/i, "").trim();
  // (And a title line, or a label before the goal.)
  out = out.replace(/^#+ [^\n]*\n+/, "").replace(/^\*\*[^*\n]{1,20}:\*\*\s*(?=\S)/, "").trim();
  if (!out) throw new Error("The model returned nothing. Try again, or pick another model.");
  return { text: out };
}
