// What the judge is given: the goal, the list, the checks, the diff (the work's files first), the browser's trail and
// the round's pictures; and the files it asks to read.
import fs from "node:fs";
import path from "node:path";
import type { LoopRound } from "../../shared/loop";
import type { Picture } from "../../shared/types";
import { hidden, scopeOf } from "../code/scope";
import { git } from "../projects";
import { folderFacts } from "../sharpen";
import { readChat } from "../store";
import { dirOf, tail, type Entry } from "./base";
import { browserTrail } from "./look";
import { projectName } from "./plan";

/** What's left out of the diff the judge reads: lock files and what's generated. */
const GENERATED = [
  "**/package-lock.json",
  "**/*.lock",
  "**/pnpm-lock.yaml",
  "**/*.min.*",
  "**/*.svg",
  "**/*.map",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/coverage/**",
  "**/*.snap",
];
/** How much of the diff the judge is given, in characters. */
const DIFF_CAP = 60_000;

/** What the judge is given, as one message (and the round's pictures). */
export async function judgeInput(
  e: Entry,
  r: LoopRound,
  folder: string,
): Promise<{ text: string; images: Picture[]; files: (paths: unknown) => string }> {
  const L = e.loop,
    chat = readChat(e.chatId),
    base = chat?.place?.base || "";
  // (What the project keeps from the model is kept from the judge, too.)
  const scope = chat ? scopeOf(chat, folder) : null,
    kept = (file: string) => !!scope && hidden(scope, file);
  const items = L.items.filter((i) => i.state !== "dropped" && !(i.by === "person" && i.state === "done"));
  const [stat, diff, files] = await Promise.all([
    base ? git(folder, ["diff", "--stat=120", base, "HEAD"]) : null,
    base
      ? git(folder, ["diff", "--no-color", base, "HEAD", "--", ".", ...GENERATED.map((g) => `:(exclude,glob)${g}`)])
      : null,
    git(folder, ["ls-files"]),
  ]);
  // The whole diff of the loop so far, up to a generous length (a judge reads fast): the files that carry the work
  // first (source before tests, notes and settings; of those the most changed first), each whole unless it alone is
  // huge. What doesn't fit is named, so the judge can ask to read it.
  const fileOf = (p: string) => /^diff --git a\/(.+?) b\//.exec(p)?.[1] || "";
  const weight = (f: string) =>
    /\.(md|txt|json|ya?ml|toml|lock|snap)$/i.test(f)
      ? 2
      : /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(f)
        ? 1
        : 0;
  const parts = (diff?.out || "")
    .split(/^(?=diff --git )/m)
    .filter(Boolean)
    .map((p) =>
      kept(fileOf(p))
        ? `${p.split("\n")[0]}\n(Not shown: this file is kept from the models by the project's settings.)\n`
        : p,
    )
    .sort((x, y) => weight(fileOf(x)) - weight(fileOf(y)) || y.length - x.length);
  let patch = "";
  const out: string[] = [];
  for (const p of parts) {
    const room = DIFF_CAP - patch.length;
    if (p.length <= room) patch += p;
    else if (room > 6000 && !out.length) {
      patch += `${p.slice(0, p.lastIndexOf("\n", room - 200) + 1)}… (cut here: ${(p.length - room).toLocaleString()} more characters of this file's changes)\n`;
      out.push(`${fileOf(p)} (its end)`);
    } else out.push(fileOf(p));
  }
  const names = files.out.split("\n").filter(Boolean);
  const shots = (r.shots || []).slice(-3),
    images: Picture[] = [];
  for (const s of shots) {
    try {
      const b = fs.readFileSync(path.join(dirOf(e.chatId), "shots", s.name));
      if (b.length < 3e6) images.push({ type: "image/png", data: b.toString("base64") });
    } catch {
      /* it's gone */
    }
  }
  const trail = browserTrail(e, r, folder);
  const checks = (r.checks || []).map(
    (c) =>
      `- ${c.name}: ${c.name.startsWith("look ") ? (c.ok ? "what was measured" : "NEW FINDINGS") : c.ok ? "passed" : "FAILED"}\n${(e
        .outputs?.[c.name]
        ? tail(e.outputs[c.name], c.ok ? 500 : 2500)
        : c.detail || ""
      )
        .split("\n")
        .map((l) => `    ${l}`)
        .join("\n")}`,
  );
  const text = [
    `The goal:\n\n${L.goal.trim()}`,
    `The checklist:\n${items.map((i) => `${i.id}: ${i.text}${i.state === "done" && i.by === "judge" ? "  [accepted in an earlier round]" : ""}`).join("\n")}`,
    `Automatic checks after round ${r.n}:\n${checks.length ? checks.join("\n") : "(None could be run: the project has no test or build script, and no page was looked at.)"}`,
    `The project:\n${folderFacts(folder, projectName(e))}`,
    `Its files (${names.length}):\n${names.slice(0, 120).join("\n")}${names.length > 120 ? "\n…" : ""}`,
    `What changed since the work started:\n${stat?.out.trim() || "(nothing)"}`,
    `The diff, all of it${out.length ? ` but for what didn't fit: ${out.join(", ")} (ask to "look" at a file you need)` : ""}:\n${patch || "(nothing)"}`,
    ...(trail.length
      ? [
          `What was done in the builder's browser this round, and what the browser's tools answered (their own words, in order):\n${trail.map((l) => `- ${l}`).join("\n")}`,
        ]
      : []),
    images.length
      ? `${images.length} screenshot${images.length === 1 ? " is" : "s are"} attached: ${shots
          .slice(0, images.length)
          .map((s, i) => `${i + 1}. ${s.of}`)
          .join("; ")}.`
      : "No screenshots were taken: what can only be seen (layout, looks) isn't shown by anything here.",
  ].join("\n\n");
  /** The files the judge asked to read, as they are now (the project's own, a few, each cut to its start). */
  const read = (paths: unknown) =>
    (Array.isArray(paths) ? paths : [])
      .map((x) =>
        String(x || "")
          .replace(/\\/g, "/")
          .replace(/^\.\//, ""),
      )
      .filter((f) => names.includes(f) && !kept(f))
      .slice(0, 4)
      .map((f) => {
        let body = "";
        try {
          body = fs.readFileSync(path.join(folder, f), "utf8");
        } catch {
          return `--- ${f}: it can't be read.`;
        }
        return `--- ${f}${body.length > 9000 ? ` (its first 9,000 of ${body.length.toLocaleString()} characters)` : ""}\n${body.slice(0, 9000)}`;
      })
      .join("\n\n");
  return { text, images, files: read };
}
