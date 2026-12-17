// The tree and its files: one folder's entries, a file's text, and saving it.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { FileText, TreeEntry, TreeList } from "../../../shared/code";
import { WIN, MAX_ENTRIES, MAX_TEXT, HEAVY, TEMP, byName, Bad, isDir, fold, plain } from "./common";
import { at } from "./inside";
import { git, gitSnap, ignoredOf } from "./git";
import { watches, know } from "./watch";

// ---- The tree and its files --------------------------------------------------------------------------------------------

/** One folder's entries: folders first, by name; with what's left out of the project and what git says. */
export async function tree(root: string, dirRaw: string): Promise<TreeList & { more?: boolean }> {
  const dir = at(root, dirRaw, { top: true });
  let names: fs.Dirent[];
  try {
    names = await fs.promises.readdir(dir.full, { withFileTypes: true });
  } catch (e: any) {
    const p = plain(e);
    throw new Bad(p.status === 500 ? 400 : p.status, e?.code === "ENOTDIR" ? "That's a file, not a folder." : p.error);
  }
  let entries: TreeEntry[] = [];
  for (const d of names) {
    if (TEMP.test(d.name)) continue;
    entries.push({
      name: d.name,
      path: dir.rel ? `${dir.rel}/${d.name}` : d.name,
      dir: d.isDirectory() || (d.isSymbolicLink() && isDir(path.join(dir.full, d.name))),
    });
  }
  entries.sort((a, b) => Number(b.dir) - Number(a.dir) || byName.compare(a.name, b.name));
  const more = entries.length > MAX_ENTRIES;
  if (more) entries = entries.slice(0, MAX_ENTRIES);
  // (The files' sizes asked for all at once, not one after another.)
  await Promise.all(
    entries.map(async (e) => {
      if (e.dir) return;
      try {
        e.size = (await fs.promises.stat(path.join(dir.full, e.name))).size;
      } catch {
        /* a broken link */
      }
    }),
  );

  if (dir.rel.split("/").some((s) => HEAVY.has(s))) for (const e of entries) e.ignored = true;
  else {
    for (const e of entries) if (e.dir && HEAVY.has(e.name)) e.ignored = true;
    const snap = await gitSnap(root);
    if (snap.state.repo) {
      const out = await ignoredOf(
        root,
        dir.rel,
        entries.filter((e) => !e.ignored).map((e) => e.path),
      );
      for (const e of entries) {
        if (e.ignored) continue;
        if (out.has(e.path)) {
          e.ignored = true;
          continue;
        }
        const m = e.dir ? (snap.dirs.has(e.path) ? "M" : undefined) : snap.marks.get(e.path);
        if (m) e.git = m;
      }
    }
  }
  const w = watches.get(fold(root));
  if (w) for (const e of entries) know(w, e.path, e.dir);
  return { dir: dir.rel, entries, ...(more ? { more } : {}) };
}

/** A file's text, as it is (line endings and a byte-order mark kept), and as git last committed it when that differs. */
export async function readFile(root: string, raw: string): Promise<FileText> {
  const f = at(root, raw);
  const st = await fs.promises.stat(f.full);
  if (st.isDirectory()) throw new Bad(400, "That's a folder, not a file.");
  const out: FileText = { path: f.rel, size: st.size, mtime: st.mtimeMs };
  if (st.size > MAX_TEXT) return { ...out, tooBig: true };
  const buf = await fs.promises.readFile(f.full);
  if (buf.subarray(0, 8192).includes(0)) return { ...out, binary: true };
  // (Not UTF-8, like an old Windows-1252 file: saving it from here would spoil it, so it counts as not text.)
  try {
    out.text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    return { ...out, binary: true };
  }
  const snap = await gitSnap(root);
  if (snap.state.repo && snap.marks.get(f.rel) === "M") {
    const r = await git(root, ["show", `HEAD:${snap.prefix}${f.rel}`], "", 8000);
    if (r.ok && r.out.length <= MAX_TEXT * 2 && !r.out.includes("\0")) {
      // (Git keeps "\n" where the file here has "\r\n", on Windows: the same line endings, so only real changes differ.)
      const head = out.text.includes("\r\n") && !r.out.includes("\r\n") ? r.out.replace(/\n/g, "\r\n") : r.out;
      if (head !== out.text) out.head = head;
    }
  }
  return out;
}

/** Saves a file: written beside it first, then put in its place, so nothing ever reads half of it. */
export function save(root: string, b: any): { mtime: number } {
  const f = at(root, b?.path);
  if (typeof b?.text !== "string") throw new Bad(400, "Nothing to save.");
  const st = (() => {
    try {
      return fs.statSync(f.full);
    } catch {
      return null;
    }
  })();
  if (st?.isDirectory()) throw new Bad(400, "That's a folder, not a file.");
  if (st && typeof b.mtime === "number" && Math.abs(st.mtimeMs - b.mtime) > 1)
    throw new Bad(409, "The file changed on disk since it was opened.", { mtime: st.mtimeMs });
  const target = st ? fs.realpathSync(f.full) : f.full; // (a link in the folder to a file in it: the file is saved, the link stays)
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = path.join(
    path.dirname(target),
    `.${path.basename(target)}.am-${crypto.randomBytes(4).toString("hex")}.tmp`,
  );
  try {
    fs.writeFileSync(tmp, b.text, st && !WIN ? { mode: st.mode } : {});
    for (let tries = 0; ; tries++) {
      try {
        fs.renameSync(tmp, target);
        break;
      } catch (e: any) {
        if (!["EPERM", "EACCES", "EBUSY"].includes(e?.code)) throw e;
        // (Another program has it open, which stops the swap on Windows but not always writing into it.)
        if (tries >= 3) {
          fs.writeFileSync(target, b.text);
          break;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* renamed away */
    }
  }
  return { mtime: fs.statSync(target).mtimeMs };
}
