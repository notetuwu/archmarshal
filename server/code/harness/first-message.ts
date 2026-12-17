// What goes before the person's words in the first message of a session: for a model on this computer the folder's
// files (folderMap), and for a session that starts fresh what was said before (earlier).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Chat } from "../../../shared/types";

/** For a model on this computer, with the first message of a session: the folder's files, so it doesn't spend its
 *  first steps listing them with ls and find (measured on 2026-12-12: it did that in nearly every task, two steps on
 *  average). Git's list when the folder is a repository (what .gitignore leaves out isn't in it), else the folder
 *  walked without node_modules and the like. A longer list gives each folder on a line with its files' names (on a copy
 *  of Archmarshal, 302 files: 48 searches in five tasks three times instead of 61 with only the folders' counts, 31
 *  calls instead of 38); a very long one only its folders with how many files each holds. */
export function folderMap(folder: string): string {
  let files: string[] = [];
  const git = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: folder,
    encoding: "utf8",
    windowsHide: true,
    timeout: 4000,
    maxBuffer: 16 << 20,
  });
  if (git.status === 0 && git.stdout.trim()) files = git.stdout.split(/\r?\n/).filter(Boolean);
  else {
    const skip = /^(node_modules|\.git|\.venv|venv|__pycache__|\.next|\.cache|target)$/;
    const walk = (dir: string, rel: string) => {
      let names: fs.Dirent[] = [];
      try {
        names = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const n of names) {
        if (files.length >= 5000) return;
        if (n.isDirectory()) {
          if (!skip.test(n.name)) walk(path.join(dir, n.name), `${rel}${n.name}/`);
        } else files.push(`${rel}${n.name}`);
      }
    };
    walk(folder, "");
  }
  if (!files.length) return "";
  files.sort();
  const MAX = 150;
  if (files.length <= MAX)
    return `(From the app: the files in this folder now, so you needn't list them.)\n${files.join("\n")}\n\n`;
  // (More: each folder on a line with its files' names, while that stays short enough.)
  const byDir = new Map<string, string[]>();
  for (const f of files) {
    const at = f.lastIndexOf("/"),
      dir = at < 0 ? "" : f.slice(0, at + 1);
    byDir.set(dir, [...(byDir.get(dir) || []), f.slice(at + 1)]);
  }
  const grouped = [...byDir].map(([dir, names]) => `${dir || "./"}: ${names.join(", ")}`).join("\n");
  if (grouped.length <= 12_000)
    return `(From the app: the files in this folder now, ${files.length.toLocaleString("en")} in all, each folder with its files, so you needn't list them.)\n${grouped}\n\n`;
  // (Too many to list: the folders two deep, with their counts, and the files at the top.)
  const counts = new Map<string, number>();
  for (const f of files) {
    const parts = f.split("/");
    const key = parts.length > 1 ? `${parts.slice(0, Math.min(2, parts.length - 1)).join("/")}/` : f;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const rows = [...counts]
    .slice(0, MAX)
    .map(([k, n]) => (k.endsWith("/") ? `${k} (${n} file${n === 1 ? "" : "s"})` : k));
  return `(From the app: what this folder holds now, ${files.length.toLocaleString("en")} files in all, so you needn't list it; find files in it with Glob.)\n${rows.join("\n")}${counts.size > MAX ? `\n… and ${counts.size - MAX} more` : ""}\n\n`;
}
/** What was said in the chat before the harness came into it (or before its session was lost), for a session that
 *  starts fresh: the summary and the last messages, shortened. */
export function earlier(chat: Chat): string {
  const before = chat.history
    .slice(chat.summarized || 0, -1)
    .filter((m) => m.role === "user" || (m.role === "assistant" && m.content.trim()));
  if (!before.length && !chat.summary) return "";
  let said = before
    .map(
      (m) =>
        `[${m.role === "user" ? "User" : "Assistant"}]\n${m.content.length > 3000 ? `${m.content.slice(0, 3000)}…` : m.content}`,
    )
    .join("\n\n");
  if (said.length > 14_000) said = `…${said.slice(-14_000)}`;
  return `${chat.summary ? `Summary of the conversation so far:\n${chat.summary}\n\n` : ""}${said ? `The conversation so far:\n\n${said}\n\n` : ""}The user's message now:\n\n`;
}
