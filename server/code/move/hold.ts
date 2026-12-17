// Moving from another folder, and taking something out of the way when it's replaced (kept a while in the system's
// temporary folder, so the replace can be undone) and putting it back.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Bad, fold, HELD, HOLD_MS, isDir, lstat, plain, within } from "./common";
import { at, rootOf } from "./paths";

/** What's held: where it was (root and path) and where it is now. Forgotten (and removed) after a while. */
export const held = new Map<string, { root: string; rel: string; full: string; timer: NodeJS.Timeout }>();
// What an earlier run of the server left behind is cleared once it's a day old.
try {
  for (const n of fs.readdirSync(HELD)) {
    const p = path.join(HELD, n),
      st = lstat(p);
    if (st && Date.now() - st.mtimeMs > 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
  }
} catch {
  /* nothing held yet */
}

/** A move that also works to another drive (copied there, then removed here). */
export function moveTo(from: string, to: string) {
  try {
    fs.renameSync(from, to);
  } catch (e: any) {
    if (e?.code !== "EXDEV") throw e;
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    fs.rmSync(from, { recursive: true, force: true, maxRetries: 2 });
  }
}
/** Moves a file or folder of another folder (`fromRoot`) into this one. Never over something that's there. */
export function move(root: string, b: any) {
  const from = at(rootOf(b?.fromRoot), b?.from, { link: true }),
    to = at(root, b?.to, { link: true });
  if (!from.rel) throw new Bad(400, "A project's folder itself can't be moved from here.");
  if (!lstat(from.full)) throw new Bad(404, "That isn't there (anymore).");
  if (within(from.full, to.full))
    throw new Bad(
      400,
      fold(from.full) === fold(to.full) ? "It's there already." : "A folder can't be moved into itself.",
    );
  if (lstat(to.full)) throw new Bad(409, "There's already something with that name.", { taken: true });
  if (!isDir(path.dirname(to.full))) throw new Bad(404, "That folder isn't there (anymore).");
  try {
    moveTo(from.full, to.full);
  } catch (e) {
    // (To another drive it's copied, then removed: half a copy isn't left lying there while the thing itself still is.)
    try {
      if (lstat(from.full) && lstat(to.full)) fs.rmSync(to.full, { recursive: true, force: true });
    } catch {
      /* what's left stays */
    }
    throw plain(e);
  }
  return { ok: true, path: to.rel };
}
export function hold(root: string, b: any) {
  const f = at(root, b?.path, { link: true });
  if (!lstat(f.full)) throw new Bad(404, "That isn't there (anymore).");
  const id = crypto.randomBytes(9).toString("hex"),
    box = path.join(HELD, id),
    full = path.join(box, path.basename(f.full));
  try {
    fs.mkdirSync(box, { recursive: true });
    moveTo(f.full, full);
  } catch (e) {
    try {
      if (lstat(f.full)) fs.rmSync(box, { recursive: true, force: true });
    } catch {
      /* stays */
    }
    throw plain(e);
  }
  const timer = setTimeout(() => {
    held.delete(id);
    try {
      fs.rmSync(box, { recursive: true, force: true });
    } catch {
      /* cleared another day */
    }
  }, HOLD_MS);
  timer.unref?.();
  held.set(id, { root, rel: f.rel, full, timer });
  return { ok: true, id };
}
export function restore(root: string, b: any) {
  const h = typeof b?.id === "string" ? held.get(b.id) : undefined;
  if (!h || fold(h.root) !== fold(root)) throw new Bad(404, "What was replaced isn't kept anymore.");
  const to = at(root, h.rel, { link: true });
  if (lstat(to.full)) throw new Bad(409, "Something else has that name now, so what was replaced can't be put back.");
  try {
    fs.mkdirSync(path.dirname(to.full), { recursive: true });
    moveTo(h.full, to.full);
  } catch (e) {
    throw plain(e);
  }
  clearTimeout(h.timer);
  held.delete(b.id);
  try {
    fs.rmSync(path.dirname(h.full), { recursive: true, force: true });
  } catch {
    /* an empty folder is left */
  }
  return { ok: true, path: to.rel };
}
