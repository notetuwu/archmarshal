// Matching paths: the files kept from the model by a project's patterns, and finding a file by some of its letters.
/** Whether a file is one of those kept from the model, by a project's patterns (shared/projects.ts, `hide`): each is
 *  a path in any of the project's folders, with "**" for any folders and "*" within a name; a name without a slash
 *  counts in every folder. What's inside a folder that matches is kept too. */
export function hiddenBy(patterns: string[]) {
  const res = patterns
    .map((p) =>
      p
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, ""),
    )
    .filter(Boolean)
    .map((p) => {
      const body = (p.includes("/") ? p : `**/${p}`)
        .split("/")
        .map((seg) =>
          seg === "**"
            ? "\u0000"
            : seg
                .replace(/[.+^${}()|[\]\\]/g, "\\$&")
                .replace(/\*/g, "[^/]*")
                .replace(/\?/g, "[^/]"),
        )
        .join("/")
        .replace(/\u0000\//g, "(?:.*/)?")
        .replace(/\/\u0000/g, "(?:/.*)?")
        .replace(/\u0000/g, ".*");
      return new RegExp(`^${body}(?:/.*)?$`, "i");
    });
  return (path: string) => res.some((r) => r.test(path));
}
/** A name's letters in order somewhere in a path, the better the nearer together and the more in the file's own name:
 *  a score, or -1 when they aren't there. */
export function fuzzy(needle: string, path: string): number {
  const n = needle.toLowerCase(),
    p = path.toLowerCase(),
    name = p.slice(p.lastIndexOf("/") + 1);
  if (!n) return 0;
  const at = name.indexOf(n);
  if (at >= 0) return 1000 - at * 2 - name.length;
  const whole = p.indexOf(n);
  if (whole >= 0) return 600 - whole - p.length / 4;
  let i = 0,
    score = 300,
    last = -1;
  for (let k = 0; k < p.length && i < n.length; k++)
    if (p[k] === n[i]) {
      if (last >= 0) score -= Math.min(20, k - last - 1);
      last = k;
      i++;
    }
  return i === n.length ? score - p.length / 4 : -1;
}
