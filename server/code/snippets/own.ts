// The person's own snippets (one file in the data folder) and a folder's own (.vscode/*.code-snippets).
import fs from "node:fs";
import path from "node:path";
import { Bad, clean, FILE, MAX_FILE, MAX_FOLDER_FILES, within, type Snippets } from "./common";
import { parseJsonc } from "./jsonc";

export function readOwn(): Snippets {
  let text: string;
  try {
    text = fs.readFileSync(FILE, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Bad(500, `The snippets couldn't be read: ${(e as Error).message}`);
  }
  try {
    return clean(parseJsonc(text), false);
  } catch (e) {
    throw new Bad(500, `The snippets file (${FILE}) isn't JSON that can be read: ${(e as Error).message}`);
  }
}

/** A folder's own snippets. Only files that are really in the folder's .vscode are read: not what a link there leads
 *  to outside the folder. */
export function readFolder(raw: unknown) {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  let real: string;
  try {
    if (!fs.statSync(root).isDirectory()) throw new Error();
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  const dir = path.join(root, ".vscode");
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { files: [] };
  }
  const files: { file: string; snippets: Snippets; error?: string }[] = [];
  for (const name of names
    .filter((n) => /\.code-snippets$/i.test(n))
    .sort()
    .slice(0, MAX_FOLDER_FILES)) {
    const full = path.join(dir, name),
      file = `.vscode/${name}`;
    try {
      if (!within(real, fs.realpathSync(full))) continue;
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      if (st.size > MAX_FILE) {
        files.push({ file, snippets: {}, error: "It's too big to read (over 1 MB)." });
        continue;
      }
      files.push({ file, snippets: clean(parseJsonc(fs.readFileSync(full, "utf8")), false) });
    } catch (e) {
      files.push({ file, snippets: {}, error: `It can't be read: ${(e as Error).message}` });
    }
  }
  return { files };
}
