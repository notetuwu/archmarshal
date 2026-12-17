// The share server's front: what answers a guest's browser. It runs in a process of its own (front.ts) that can read what's
// shared and the built page, write nothing, and start nothing; so it decides nothing either. Who a visitor is and what
// they may reach is asked of Archmarshal for every request (desk.ts, where the routes are), and what's done here is what
// a visitor's bytes touch: reading the request, the checks of where it comes from, sending files, reading folders, and
// previews of documents guests may have uploaded.
//
// The page a guest opens is Archmarshal's own Drive (dist/guest.html, src/guest.tsx), so its requests are Drive's. Here:
//   GET    /                        the guest's page (dist/guest.html)
//   GET    /assets/…, /icons/…      the built page's files
//   GET    /app                     a link for apps opened in a browser (its token is after the #, never sent): the same
//                                   page, saying it's for an app
//   GET    /inv/:token              an invite link opened: the same page, with a button. Nothing is used up yet: chat and
//                                   mail programs open every link themselves first, to show a preview of it
//   everything else                 desk.ts
//
// Every request: its Host, Origin and where the browser says it comes from are checked first.
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { list } from "../drive/files";
import { preview } from "../drive/preview";
import { PathError, resolveDir } from "../drive/safe";
import { etagAt } from "./etag";
import { sendFile } from "../drive/send";
import type { Ask, Desk, Reply } from "./desk";
import { GUEST_EDIT_ROUTES } from "../../shared/drive-share";
import { clientOf, gate, LIMITS, mayDawdle, take } from "./limits";
import { NO_PAGE } from "./page";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".m4v": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".json": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
};

const no = (status: number, message: string) => Object.assign(new Error(message), { status });

/** Only this server's own address may ask: an Origin from anywhere else is refused, whatever cookie it carries
 *  (the same rule the paired phones go by, server/remote.ts). The address it answers at is the host the request came
 *  to, or the public one it's published at (mail.ts's setPublicBase, once it's behind a proxy over the internet). */
function ownOrigin(req: IncomingMessage, base: string): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // no Origin: a link opened in a browser, or a plain client.
  if (origin === "null") return false; // a sandboxed frame: not ours.
  const host = (o: string) => o.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const hosts = [req.headers.host || "", ...(base ? [host(base)] : [])];
  return hosts.some((h) => h && host(origin) === h);
}

/** The host a request names must be this server's own: this computer's (127.0.0.1, localhost) or a Tailscale name
 *  (*.ts.net, where Funnel publishes it). Anything else is a page elsewhere pointing its own name at this computer
 *  (DNS rebinding), refused before anything is read. */
function ownHost(req: IncomingMessage): boolean {
  const host = String(req.headers.host || "")
    .toLowerCase()
    .replace(/:\d+$/, "");
  return (
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "[::1]" ||
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host)
  );
}
/** A request a browser marks as coming from another site is refused (the session cookie is SameSite=Strict as well;
 *  this holds for the routes that need none) — all but a link to the page or an invite being opened as a page of its
 *  own: that's someone clicking it in their webmail. */
function crossSite(req: IncomingMessage, p: string): boolean {
  if (String(req.headers["sec-fetch-site"] || "") !== "cross-site") return false;
  const opened =
    req.method === "GET" &&
    req.headers["sec-fetch-mode"] === "navigate" &&
    req.headers["sec-fetch-dest"] === "document";
  return !(opened && (p === "/" || p === "/app" || p.startsWith("/inv/")));
}

async function readJson(req: IncomingMessage, max = 4 * 1024): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw no(400, "That's too much to ask with.");
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}

/** Previews being made: two at once for all guests together, the rest wait. And folders being read: four (one of
 *  thousands of files is real work). */
const work = gate(2, 300);
const reading = gate(4, 300);

/** One guest request. Answers it however it goes; never throws past this. */
export async function handleShareRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  desk: Desk,
): Promise<void> {
  const p = url.pathname,
    method = req.method || "GET",
    client = clientOf(req),
    address = url.pathname + url.search;
  const send = (status: number, b: unknown, who: string | null = null, cookies?: string[]) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(cookies ? { "Set-Cookie": cookies } : {}),
    });
    res.end(JSON.stringify(b));
    desk.log(who, method, address, status);
  };
  const say = (r: Reply) => {
    if (r.do === "json") send(r.status, r.body, r.who, r.cookies);
    else send(500, { error: "Something went wrong." });
  };
  // (Before anything else: not too many from one visitor — unlogged past the limit, or the log would be what fills the
  // disk —, this server's own host, not another site's request.)
  if (!take(`req:${client}`, LIMITS.requests.max, LIMITS.requests.ms)) {
    res
      .writeHead(429, { "Content-Type": "application/json", "Retry-After": "60" })
      .end(JSON.stringify({ error: "Too many requests. Wait a minute." }));
    return;
  }
  if (!ownHost(req)) {
    send(421, { error: "Not this server's address." });
    return;
  }
  if (!ownOrigin(req, desk.base()) || crossSite(req, p)) {
    send(403, { error: "Not for you." });
    return;
  }
  let who: string | null = null;
  try {
    if ((p === "/" || p === "/app" || /^\/inv\/[\w-]{1,100}$/.test(p)) && method === "GET") {
      let html = NO_PAGE;
      try {
        html = fs.readFileSync(path.join(DIST(), "guest.html"), "utf8");
      } catch {
        /* no built page */
      }
      res
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": PAGE_CSP,
        })
        .end(html);
      desk.log(null, method, address, 200);
      return;
    }
    const asset = method === "GET" ? staticFile(p) : null;
    if (asset) {
      await sendFile(req, res, asset.file, asset.headers);
      return;
    }
    // (A program's link for apps comes as `Authorization: Bearer <token>`, with no cookies; when there's one, cookies the
    // browser sent along are left out, so the two credentials never mix. A header that isn't a bearer token is a wrong
    // token: it counts as a failed try.)
    const auth = req.headers.authorization;
    const bearer =
      auth === undefined ? undefined : (/^Bearer ([A-Za-z0-9_-]{1,200})$/.exec(String(auth).trim())?.[1] ?? "");
    const ask: Ask = {
      method,
      address,
      cookie: bearer === undefined ? String(req.headers.cookie || "").slice(0, 8192) : "",
      client,
      ...(bearer === undefined ? {} : { bearer }),
      ...(method === "PUT" && req.headers["if-match"] !== undefined
        ? { ifMatch: String(req.headers["if-match"]).slice(0, 200) }
        : {}),
    };
    if (p === "/api/drive/upload" && method === "POST") {
      await upload(req, ask, desk, say);
      return;
    }
    // (A link for apps saving a new version of a file: streamed the same way, the desk checks and writes it.)
    if (p === "/api/drive/file" && method === "PUT") {
      await upload(req, ask, desk, say);
      return;
    }
    let r = await desk.ask(ask);
    if (r.do === "code" && bearer === undefined)
      r = await desk.ask({ ...ask, code: String((await readJson(req))?.code || "").slice(0, 100) });
    // (A guest's change: what to change comes as a small JSON body, read only once the desk has said this guest may ask
    // for it at all — signed in, the share theirs, the change granted them; edits.ts checks all of it, on Archmarshal's side.)
    if (r.do === "body" && method === "POST" && GUEST_EDIT_ROUTES.includes(p))
      r = await desk.ask({ ...ask, body: await readJson(req, 64 * 1024) });
    // (The same for a guest's new link for apps: its small body is read only once the desk knows a signed-in guest asks.)
    else if (r.do === "body" && method === "POST" && p === "/api/applinks" && bearer === undefined)
      r = await desk.ask({ ...ask, body: await readJson(req) });
    if (r.do === "json" || r.do === "code" || r.do === "body") {
      say(r);
      return;
    }
    who = r.who;
    if (r.do === "bytes") {
      res
        .writeHead(200, {
          "Content-Type": r.type,
          "Cache-Control": `private, max-age=${r.keep}`,
          "Content-Length": r.bytes.length,
        })
        .end(method === "HEAD" ? undefined : r.bytes);
      desk.log(who, method, address, 200);
      return;
    }
    if (r.do === "preview") {
      const { full } = r;
      send(
        200,
        await work(() => preview(full)).catch((e) => {
          if (e.status) throw e;
          return { kind: "none" as const };
        }),
        who,
      );
      return;
    }
    if (r.do === "list") {
      const { folder, rel, q, folders, upload: up, may, etags } = r;
      const entries = await reading(async () => {
        const all = (await list(folder, rel, q ? { q } : {})).filter((e) => !folders || e.dir);
        return (
          await desk.kept(
            ask,
            all.map(({ name, dir }) => ({ name, dir })),
          )
        ).map((i) => all[i]);
      });
      // (A link for apps keeps files in step: each file's version, etag.ts.)
      const dir = etags ? resolveDir(folder, rel) : "";
      const listed = etags
        ? entries.map((e) => (e.dir ? e : { ...e, etag: etagAt(path.join(dir, e.name)) || "" }))
        : entries;
      send(200, folders ? { children: listed } : { entries: listed, upload: up, may }, who);
      return;
    }
    // (A part of it when asked — a video seeks — and never a page: no scripts run from it, as the drive's own files.)
    const ext = path.extname(r.full).toLowerCase();
    const status = await sendFile(
      req,
      res,
      r.full,
      {
        "Content-Type": TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
        ...((): Record<string, string> => {
          const e = etagAt(r.full);
          return e ? { ETag: `"${e}"` } : {};
        })(),
        "Content-Security-Policy": ext === ".pdf" ? "frame-ancestors 'self'" : FILE_CSP,
        ...(r.download
          ? { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(r.full))}` }
          : {}),
      },
      true,
    );
    desk.log(who, method, address, status);
  } catch (e) {
    if (res.headersSent || res.writableEnded) {
      res.end();
      return;
    }
    // (Only what was written for a guest to read is said: anything else could name this computer's folders.)
    const status = e instanceof PathError ? 400 : (e as { status?: number }).status || 500;
    if (status === 500) console.error("[share]", e);
    send(status, { error: status === 500 ? "Something went wrong." : (e as Error).message }, who);
  }
}

/** An upload, handed on piece by piece as it arrives: it's Archmarshal that writes it (uploads.ts). */
async function upload(req: IncomingMessage, ask: Ask, desk: Desk, say: (r: Reply) => void): Promise<void> {
  const begun = await desk.begin(ask, req.headers["content-length"]);
  if ("refused" in begun) {
    say(begun.refused);
    return;
  }
  const { id, who } = begun;
  let idle: NodeJS.Timeout | undefined,
    over = false;
  const wake = () => {
    clearTimeout(idle);
    idle = setTimeout(() => req.destroy(), LIMITS.uploadIdleMs);
  };
  mayDawdle.add(req);
  try {
    wake();
    for await (const c of req) {
      wake();
      await desk.piece(id, c as Buffer);
    }
    over = true;
    say(await desk.end(id));
  } catch (e) {
    const { status, message } = e as { status?: number; message: string };
    say({ do: "json", status: status || 400, body: { error: status ? message : "The upload stopped half-way." }, who });
  } finally {
    clearTimeout(idle);
    if (!over) await desk.drop(id).catch(() => {});
  }
}

const DIST = () => (process.env.PORTAL_DIST ? path.resolve(process.env.PORTAL_DIST) : path.join(process.cwd(), "dist"));
const STATIC: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
};
/** A file of the built page (dist/assets, the mark, the icons): only plain files under dist, never anything else. */
function staticFile(p: string): { file: string; headers: Record<string, string> } | null {
  if (!/^\/(assets\/[\w@-][\w.@-]*|icons\/[\w-][\w.-]*|archmarshal-mark\.svg|logo\.svg)$/.test(p) || p.includes(".."))
    return null;
  const file = path.join(DIST(), p);
  return {
    file,
    headers: {
      "Content-Type": STATIC[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": p.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=3600",
    },
  };
}

/** What a file served to a guest may do in the browser: nothing — no scripts, nothing fetched but its own pictures
 *  and sound, framed only by the guest's own page. (A PDF gets only the framing rule: the browser's PDF viewer
 *  doesn't run under a sandbox.) */
const FILE_CSP =
  "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
/** The guest's page: only its own scripts (the built page has no inline ones), its own requests, frames of its own
 *  files (a PDF), and never framed by anyone. */
const PAGE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
