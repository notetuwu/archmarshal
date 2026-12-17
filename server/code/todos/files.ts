// Which files are looked through: the ones git knows or would add, or without git every file under the folder.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { HEAVY, MAX_FILES } from "./common";

/** The files git knows or would add (so not what it ignores), relative to the folder; null without git or a repository. */
export function gitFiles(root: string): Promise<string[] | null> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0,
      over = false;
    const child = spawn(
      "git",
      [
        "--no-optional-locks",
        "-C",
        root,
        "-c",
        "core.quotepath=off",
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
      ],
      { windowsHide: true, timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    child.on("error", () => done(null));
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 48e6) {
        over = true;
        child.kill();
      } else chunks.push(c);
    });
    child.on("close", (code) =>
      done(code === 0 && !over ? Buffer.concat(chunks).toString("utf8").split("\0").filter(Boolean) : null),
    );
  });
}

/** Without git: every file under the folder, the heavy folders and links left out. */
export async function walk(root: string): Promise<string[]> {
  const out: string[] = [],
    todo = [""];
  while (todo.length && out.length <= MAX_FILES) {
    const dir = todo.pop()!;
    let names: fs.Dirent[];
    try {
      names = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) {
      const rel = dir ? `${dir}/${d.name}` : d.name;
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) {
        if (!HEAVY.has(d.name)) todo.push(rel);
      } else if (d.isFile()) out.push(rel);
    }
  }
  return out;
}

/** The folder's files (what git ignores and the heavy folders left out), relative to it; `more`: there are more. */
export async function listFiles(root: string): Promise<{ files: string[]; more: boolean }> {
  let files = (await gitFiles(root)) ?? (await walk(root));
  // (A name with ".." or a drive in it can't come from either, but nothing that could leave the folder gets through.)
  files = [...new Set(files)].filter(
    (f) => !path.isAbsolute(f) && !f.split("/").some((s) => s === ".." || HEAVY.has(s)),
  );
  const more = files.length > MAX_FILES;
  return { files: more ? files.slice(0, MAX_FILES) : files, more };
}
