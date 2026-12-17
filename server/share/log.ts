// The log of the share server: one line per request, when, who, what and the answer. Signed-in guests in
// data/drive-shares.log, everyone else in data/drive-shares-visitors.log, so a stranger's requests can't push a guest's
// out. Each is kept to MAX bytes and one older file of the same, and a line to a few hundred characters: the log must
// never be what fills the disk. An invite's token isn't written down.
//
// What matters afterwards (a file opened or downloaded, an upload, a sign-in) is also in data/drive-shares-files.log, the
// same thing by the same guest once in ten minutes: a guest who asks for things over and over can't push it out.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

const MAX = 5 * 1024 * 1024;
const LINE = 400;
const AGAIN = 10 * 60_000,
  lately = new Map<string, number>();

function write(name: string, line: string) {
  const file = path.join(DATA, name);
  try {
    if (fs.statSync(file).size > MAX) fs.renameSync(file, `${file}.1`);
  } catch {
    /* none yet */
  }
  fs.appendFileSync(file, line, { mode: 0o600 });
}

/** What a request did that's worth keeping, in the same words however it was asked; "" for looking around. */
function deed(method: string, url: URL): string {
  const p = url.pathname,
    q = url.searchParams,
    plain = (s: string | null) =>
      String(s || "")
        .split(/[/\\]+/)
        .filter((x) => x && x !== ".")
        .join("/");
  if (p === "/api/drive/file" && method === "PUT")
    return `saved a new version of ${q.get("drive")} ${plain(q.get("path"))}`;
  if (p === "/api/drive/file" || (p === "/api/drive/thumb" && q.get("full") === "1"))
    return `${q.get("download") ? "downloaded" : "opened"} ${q.get("drive")} ${plain(q.get("path"))}`;
  if (p === "/api/drive/upload")
    return `uploaded ${q.get("drive")} ${plain(`${q.get("dir") || ""}/${q.get("name") || ""}`)}`;
  if (method === "POST" && (p.startsWith("/inv/") || p === "/verify-code"))
    return p === "/verify-code" ? "signed in with a code" : "signed in with an invite";
  return "";
}

export function logAccess(who: string | null, method: string, url: URL, status: number) {
  try {
    const what = (url.pathname.startsWith("/inv/") ? "/inv/…" : url.pathname + url.search).slice(0, LINE);
    const now = Date.now(),
      at = new Date(now).toISOString();
    write(
      who ? "drive-shares.log" : "drive-shares-visitors.log",
      `${at}\t${who || "—"}\t${method} ${what}\t${status}\n`,
    );
    const did =
      who && status < 400
        ? deed(method, url)
            .replace(/[\x00-\x1f\x7f]/g, " ")
            .slice(0, LINE)
        : "";
    if (!did) return;
    const key = `${who}|${did.toLowerCase()}`;
    if (!did.startsWith("uploaded") && !did.startsWith("saved") && now - (lately.get(key) || 0) < AGAIN) return;
    if (lately.size > 20_000) lately.clear();
    lately.set(key, now);
    write("drive-shares-files.log", `${at}\t${who}\t${did}\n`);
  } catch {
    /* the log never breaks a request */
  }
}
