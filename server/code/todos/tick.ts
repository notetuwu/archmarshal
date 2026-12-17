// Ticking or unticking a box in a file on disk that isn't open in the editor.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Bad, KEEP, MAX_SIZE, WIN } from "./common";
import { at, lstat, rootOf } from "./paths";

/** Ticks or unticks the box at a line of a file on disk: only that one character changes, and only when the line still
 *  is what the page saw (`expect`: its first KEEP characters) and still has a box there. */
export function tick(b: any): { ok: true; mtime: number } {
  const root = rootOf(b?.root),
    f = at(root, b?.path);
  const line = Math.floor(Number(b?.line)),
    col = Math.floor(Number(b?.col));
  if (!(line >= 1) || !(col >= 1)) throw new Bad(400, "Say which line and where the box is in it.");
  const st = lstat(f.full);
  if (!st) throw new Bad(404, "That file isn't there (anymore).");
  if (!st.isFile()) throw new Bad(400, "That isn't a plain file.");
  if (st.size > MAX_SIZE) throw new Bad(400, "That file is too big to change from here.");
  const buf = fs.readFileSync(f.full);
  let text: string;
  try {
    if (buf.subarray(0, 8192).includes(0)) throw new Error("binary");
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    throw new Bad(400, "That file isn't plain text.");
  }
  let start = 0;
  for (let n = 1; n < line; n++) {
    const i = text.indexOf("\n", start);
    if (i < 0) {
      start = -1;
      break;
    }
    start = i + 1;
  }
  const changed = () => new Bad(409, "That line changed since it was read. Look again, then tick it.");
  if (start < 0) throw changed();
  let end = text.indexOf("\n", start);
  if (end < 0) end = text.length;
  const was = text.slice(start, end).replace(/\r$/, "");
  // (`col`: where the "[" is, from 1.)
  if (
    (typeof b?.expect === "string" && was.slice(0, KEEP) !== b.expect) ||
    was[col - 1] !== "[" ||
    was[col + 1] !== "]" ||
    !/[ xX]/.test(was[col] || "")
  )
    throw changed();
  const next = text.slice(0, start + col) + (b?.done ? "x" : " ") + text.slice(start + col + 1);
  if (next === text) return { ok: true, mtime: st.mtimeMs };
  // Written beside it first, then put in its place, so nothing ever reads half of it (the name is one the folder's
  // watcher leaves out).
  const tmp = path.join(
    path.dirname(f.full),
    `.${path.basename(f.full)}.am-${crypto.randomBytes(4).toString("hex")}.tmp`,
  );
  try {
    fs.writeFileSync(tmp, next, WIN ? {} : { mode: st.mode });
    try {
      fs.renameSync(tmp, f.full);
    } catch (e: any) {
      // (Another program has it open, which stops the swap on Windows but not always writing into it.)
      if (!["EPERM", "EACCES", "EBUSY"].includes(e?.code)) throw e;
      fs.writeFileSync(f.full, next);
    }
  } catch (e: any) {
    throw new Bad(
      400,
      ["EPERM", "EACCES", "EBUSY"].includes(e?.code)
        ? "The file can't be changed right now (no permission, or another program has it open)."
        : String(e?.message || e),
    );
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* renamed away */
    }
  }
  return { ok: true, mtime: fs.statSync(f.full).mtimeMs };
}
