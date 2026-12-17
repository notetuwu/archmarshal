// Links for apps following a folder the owner renamed or moved in Drive (as shares do, store/'s followMove).
import { readLinks, writeLinks } from "./applinks";

/** A folder was renamed or moved in Drive: links to it, and to what's under it, go along (as shares do). A guest's is a path
 *  inside its share (`shares`: as they were before): it changes when the folder lies inside that, not when the share itself
 *  went along; one moved out of the share isn't followed, and opens nothing. */
export function followLinks(
  drive: string,
  from: string,
  to: string,
  fold: (s: string) => string,
  segs: (s: string) => string[],
  shares: { id: string; drive: string; rel: string }[],
): void {
  const a = fold(segs(from).join("/")),
    b = segs(to).join("/");
  if (!a || !b) return;
  const list = readLinks();
  let changed = false;
  for (const x of list) {
    if (x.by) {
      const s = shares.find((y) => y.id === x.share),
        top = s ? segs(s.rel).join("/") : "",
        in_ = top ? `${top}/` : "";
      const full = in_ + x.rel,
        was = fold(full),
        next = b + full.slice(a.length);
      if (
        !s ||
        s.drive !== drive ||
        !x.rel ||
        (was !== a && !was.startsWith(`${a}/`)) ||
        !a.startsWith(fold(in_)) ||
        !fold(next).startsWith(fold(in_))
      )
        continue;
      x.rel = next.slice(in_.length);
      changed = true;
      continue;
    }
    if (x.drive !== drive) continue;
    const rel = segs(x.rel).join("/"),
      f = fold(rel);
    if (f !== a && !f.startsWith(`${a}/`)) continue;
    x.rel = b + rel.slice(a.length);
    changed = true;
  }
  if (changed) writeLinks(list);
}
