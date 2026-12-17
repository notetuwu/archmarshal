// Previews: a file's bytes sent as they are (a range of them too), and the folder served as a site at an address
// of its own.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type http from "node:http";
import { DATA } from "../../store";
import { Bad, isDir, fold } from "./common";
import { at } from "./inside";
import { SITE_TYPES } from "./mime";

const MAX_RAW = 50 * 1024 * 1024;

/** Sends a file's bytes (or the part a `Range` asks for, which is how a video is skipped through). `policy`: what the
 *  browser may let it do when it's opened as a page of its own. */
export function sendFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  full: string,
  types: Record<string, string>,
  policy: string,
) {
  const st = fs.statSync(full);
  if (!st.isFile()) throw new Bad(400, "That's a folder, not a file.");
  if (st.size > MAX_RAW) throw new Bad(413, "That file is too big to show here.");
  const type = types[path.extname(full).slice(1).toLowerCase()] || "application/octet-stream";
  const head: Record<string, string | number> = {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
  };
  // (A PDF is shown by the browser's own reader, which won't start in a sandbox; it can't run anything of this origin.)
  if (type !== "application/pdf") head["Content-Security-Policy"] = policy;
  // (A sandboxed preview has no origin of its own: its module scripts, fetch and fonts are only given to it with this.
  // It names the page's own "null" origin, so an ordinary web page elsewhere still can't read the files.)
  if (req.headers.origin === "null") head["Access-Control-Allow-Origin"] = "null";
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  let start = 0,
    end = st.size - 1,
    status = 200;
  if (m && (m[1] || m[2]) && st.size) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(end, Number(m[2]));
    } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${st.size}` });
      res.end();
      return;
    }
    status = 206;
    head["Content-Range"] = `bytes ${start}-${end}/${st.size}`;
  }
  head["Content-Length"] = st.size ? end - start + 1 : 0;
  res.writeHead(status, head);
  if (req.method === "HEAD" || !st.size) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(full, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/** Folders shown as a site (an HTML preview): a name nobody can guess → the folder. Only while the server runs. */
const sites = new Map<string, string>();
/** POST /api/code/site: the address a folder's pages are served under. The name is made from the folder and a secret
 *  of this computer's, so it stays the same when the server starts again (an open preview keeps working). */
let siteKey: Buffer | null = null;
export function site(root: string): { base: string } {
  if (!siteKey) {
    const file = path.join(DATA, "code", "site.key");
    try {
      siteKey = fs.readFileSync(file);
    } catch {
      /* none yet */
    }
    if (!siteKey || siteKey.length < 32) {
      siteKey = crypto.randomBytes(32);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, siteKey);
      } catch {
        /* this run only */
      }
    }
  }
  const token = crypto.createHmac("sha256", siteKey).update(fold(root)).digest("hex").slice(0, 32);
  if (!sites.has(token) && sites.size >= 64) sites.delete(sites.keys().next().value!);
  sites.set(token, root);
  return { base: `/api/code/site/${token}/` };
}
/** GET /api/code/site/<token>/<path>: a file of that folder (a folder's index.html). The page may run scripts but is
 *  kept in a sandbox: an origin of its own, so it can't read anything of Archmarshal's. */
export function siteFile(rest: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const cut = rest.indexOf("/"),
    token = cut < 0 ? rest : rest.slice(0, cut),
    root = sites.get(token);
  if (!root || !isDir(root)) throw new Bad(404, "This preview isn't there anymore. Open it again.");
  let rel: string;
  try {
    rel = decodeURIComponent(cut < 0 ? "" : rest.slice(cut + 1));
  } catch {
    throw new Bad(400, "Say which path.");
  }
  // (An absolute path, or one with a drive, is never a page of the site.)
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Bad(400, "That path is outside the folder.");
  const f = at(root, rel, { top: true });
  let full = f.full;
  if (isDir(full)) {
    // (Without the slash at its end, the page's own links would be read against the folder above.)
    if (cut < 0 || (rel && !rel.endsWith("/"))) {
      res.writeHead(302, {
        Location: `/api/code/site/${token}/${f.rel ? f.rel.split("/").map(encodeURIComponent).join("/") + "/" : ""}`,
        "Cache-Control": "no-store",
      });
      res.end();
      return;
    }
    full = path.join(full, "index.html");
  }
  if (!fs.existsSync(full)) throw new Bad(404, "There's no such page in this folder.");
  sendFile(req, res, full, SITE_TYPES, "sandbox allow-scripts allow-forms allow-popups");
}
