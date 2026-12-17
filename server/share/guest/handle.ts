// One guest request, from its first checks to its answer: the page, its assets, and whatever the desk answers.
import fsp from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { PathError } from "../../drive/safe";
import { sendFile } from "../../drive/send";
import { preview } from "../../drive/preview";
import type { Ask, Desk, Reply } from "../desk";
import { GUEST_EDIT_ROUTES } from "../../../shared/drive-share";
import { clientOf, LIMITS, take } from "../limits";
import { NO_PAGE } from "../page";
import { crossSite, ownHost, ownOrigin, readJson } from "./checks";
import { DIST, PAGE_CSP, staticFile } from "./files";
import { upload } from "./upload";
import { listed, sendGuestFile, work } from "./send";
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
        html = await fsp.readFile(path.join(DIST(), "guest.html"), "utf8");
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
      send(200, await listed(r, ask, desk), who);
      return;
    }
    const status = await sendGuestFile(req, res, r);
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
