// Reading through a folder for the lines that may hold a to-do: one look at a time per folder, a file read again only
// when its size or time changed.
import fs from "node:fs";
import path from "node:path";
import { KEEP, MAX_HITS, MAX_LINE, MAX_SIZE, MAYBE, PER_FILE, SKIP, type Lines } from "./common";
import { listFiles } from "./files";
import { fold, rootOf } from "./paths";

/** The lines of a text that may hold a to-do. */
export function linesOf(text: string): Lines {
  const out: Lines = [];
  let line = 1,
    counted = 0,
    m: RegExpExecArray | null;
  MAYBE.lastIndex = 0;
  while (out.length < PER_FILE && (m = MAYBE.exec(text))) {
    const start = m.index ? text.lastIndexOf("\n", m.index - 1) + 1 : 0;
    let end = text.indexOf("\n", m.index);
    if (end < 0) end = text.length;
    for (;;) {
      const i = text.indexOf("\n", counted);
      if (i < 0 || i >= start) break;
      line++;
      counted = i + 1;
    }
    // (A very long line is something packed or generated, not written.)
    if (end - start <= MAX_LINE) out.push([line, text.slice(start, end).replace(/\r$/, "").slice(0, KEEP)]);
    if (end >= text.length) break;
    MAYBE.lastIndex = end + 1;
  }
  return out;
}

/** What was found per folder and file, kept while the file's size and time stay the same. */
export interface Seen {
  size: number;
  mtime: number;
  lines: Lines;
}
export const caches = new Map<string, Map<string, Seen>>();
export const running = new Map<string, Promise<{ byFile: Map<string, Seen>; more: boolean }>>();

/** Reads a file's lines, or nothing: not a plain file (a link, a folder), too big, not text. */
export async function readOne(root: string, rel: string, had: Seen | undefined): Promise<Seen | null> {
  const full = path.join(root, rel);
  let st: fs.Stats;
  try {
    st = await fs.promises.lstat(full);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  if (had && had.size === st.size && had.mtime === st.mtimeMs) return had;
  const seen: Seen = { size: st.size, mtime: st.mtimeMs, lines: [] };
  if (!st.size || st.size > MAX_SIZE) return seen;
  let buf: Buffer;
  try {
    buf = await fs.promises.readFile(full);
  } catch {
    return null;
  }
  if (buf.subarray(0, 8192).includes(0)) return seen;
  seen.lines = linesOf(buf.toString("utf8"));
  return seen;
}

/** Looks through a folder, one look at a time per folder: who asks while one is under way gets the next one, which
 *  starts when that one is done (so the answer is never older than the question). */
export const queued = new Map<string, Promise<{ byFile: Map<string, Seen>; more: boolean }>>();
export function scan(root: string): Promise<{ byFile: Map<string, Seen>; more: boolean }> {
  const k = fold(root),
    going = running.get(k);
  if (going) {
    let next = queued.get(k);
    if (!next)
      queued.set(
        k,
        (next = going
          .catch(() => {})
          .then(() => {
            queued.delete(k);
            return scan(root);
          })),
      );
    return next;
  }
  const work = (async () => {
    const { files, more } = await listFiles(root);
    const had = caches.get(k) || new Map<string, Seen>(),
      now = new Map<string, Seen>();
    const list = files.filter((f) => !SKIP.test(f));
    let i = 0;
    await Promise.all(
      Array.from({ length: Math.min(48, list.length) }, async () => {
        while (i < list.length) {
          const rel = list[i++];
          const seen = await readOne(root, rel, had.get(rel));
          if (seen) now.set(rel, seen);
        }
      }),
    );
    if (caches.size > 12) caches.clear();
    caches.set(k, now);
    return { byFile: now, more };
  })().finally(() => running.delete(k));
  running.set(k, work);
  return work;
}

export async function found(body: any) {
  const root = rootOf(body?.root);
  const { byFile, more } = await scan(root);
  const files: { path: string; lines: Lines }[] = [];
  let hits = 0,
    cut = more;
  for (const [rel, seen] of byFile) {
    if (!seen.lines.length) continue;
    if (hits + seen.lines.length > MAX_HITS) {
      cut = true;
      break;
    }
    hits += seen.lines.length;
    files.push({ path: rel, lines: seen.lines });
  }
  // Which of the files open in the editor belong to what's looked through (their text is read by the page itself).
  const open: unknown[] = Array.isArray(body?.open) ? body.open.slice(0, 500) : [];
  const known = open.filter((p): p is string => typeof p === "string" && byFile.has(p));
  return { files, known, scanned: byFile.size, more: cut };
}
