// A file's version, for programs that keep files in step (a link for apps, applinks.ts): it changes whenever the file
// does. Made from what the disk says of it — which file it is (its number), its size and when it was last written, to the
// nanosecond — hashed, so it says nothing of the disk itself. Cheap: no file is read for it. A file replaced through
// PUT /api/drive/file is a new file (a new number), so its version changes even when size and time happen to match.
// Sent bare in JSON (`etag`) and quoted in the ETag header; If-Match takes either.
import crypto from "node:crypto";
import fs from "node:fs";

export function etagOf(st: fs.BigIntStats): string {
  return crypto
    .createHash("sha256")
    .update(`${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}`)
    .digest("base64url")
    .slice(0, 27);
}
/** The version of the file at `full`, or null when it isn't a file there. */
export function etagAt(full: string): string | null {
  try {
    const st = fs.statSync(full, { bigint: true });
    return st.isFile() ? etagOf(st) : null;
  } catch {
    return null;
  }
}
/** An If-Match header's version (`"x"`, `W/"x"` or `x`); "" for none. */
export const askedEtag = (h: unknown) =>
  String(h ?? "")
    .trim()
    .replace(/^W\//, "")
    .replace(/^"(.*)"$/, "$1")
    .slice(0, 100);
