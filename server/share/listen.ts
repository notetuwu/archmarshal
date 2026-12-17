// The share server's HTTP server: on 127.0.0.1 only (whatever reaches it from outside comes through Tailscale Funnel,
// funnel.ts), with what holds for every answer and the limits on connections. What it answers is guest.ts's. It runs in
// the front's process (front-child.ts); in tests also in theirs (server.ts).
import http from "node:http";
import type { Desk } from "./desk";
import { handleShareRequest } from "./guest";
import { clientOf, LIMITS, mayDawdle } from "./limits";

/** A header on every answer of the share server, so the Funnel setup can tell it answers at the public address and
 *  not something else Tailscale serves (funnel.ts's reaches). */
export const SHARE_MARK = "X-Archmarshal-Share";

export function shareServer(desk: Desk): http.Server {
  /** Requests under way, by visitor (LIMITS.atOnce). */
  const atOnce = new Map<string, number>();
  const s = http.createServer((req, res) => {
    res.setHeader(SHARE_MARK, "1");
    // (No longer listening, another one has taken over: the connection isn't used again.)
    if (!s.listening) res.setHeader("Connection", "close");
    // (Every answer: no guessing at types, no referrer sent on, not framed and never opened by another site's page,
    // no access to camera, microphone or place, and — on the public address — HTTPS only. A route may set a looser
    // Content-Security-Policy for itself: the page, a file.)
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    if (/\.ts\.net(:\d+)?$/i.test(String(req.headers.host || "")))
      res.setHeader("Strict-Transport-Security", "max-age=31536000");
    // (One visitor can't hold every connection: so many at once, and a body that doesn't arrive ends the request —
    // only a signed-in guest's upload may take its time, guest.ts.)
    const client = clientOf(req),
      now = (atOnce.get(client) || 0) + 1;
    atOnce.set(client, now);
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      clearTimeout(slow);
      const left = (atOnce.get(client) || 1) - 1;
      if (left > 0) atOnce.set(client, left);
      else atOnce.delete(client);
    };
    const slow = setTimeout(() => {
      if (!req.complete && !mayDawdle.has(req)) req.socket.destroy();
    }, LIMITS.bodyMs);
    // (Answered before its body was all here, a refusal: a second to read the answer, then the connection is cut. It
    // counts as theirs until then.)
    res.once("close", () => {
      if (req.complete) done();
      else
        setTimeout(() => {
          if (!req.complete) req.socket.destroy();
          done();
        }, 1000);
    });
    if (now > LIMITS.atOnce) {
      res
        .writeHead(429, { "Content-Type": "application/json", "Retry-After": "10" })
        .end(JSON.stringify({ error: "Too many requests. Wait a minute." }));
      return;
    }
    let url: URL;
    try {
      url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    } catch {
      res
        .writeHead(400, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: "That isn't an address." }));
      return;
    }
    void handleShareRequest(req, res, url, desk).catch((e) => {
      console.error("[share]", e);
      if (!res.headersSent)
        res
          .writeHead(500, { "Content-Type": "application/json" })
          .end(JSON.stringify({ error: "Something went wrong." }));
      else res.end();
    });
  });
  // (Slow or idle connections can't pile up: the headers must come within twenty seconds, an idle connection closes
  // after five, one on which nothing moves after two minutes, a request — an upload of up to 2 GB included — may take two
  // hours at most, and no more than a thousand connections are open at once.)
  s.headersTimeout = 20_000;
  s.keepAliveTimeout = 5_000;
  s.requestTimeout = 2 * 3_600_000;
  s.maxHeadersCount = 60;
  s.timeout = 120_000;
  s.maxConnections = 1000;
  return s;
}

/** Listens on `from` or the first free port after it (0 takes whatever the computer offers); answers with the port.
 *  `exact`: on that one only (the one before is just letting go of it: tried for a few seconds). */
export async function listenFrom(s: http.Server, from: number, exact = false): Promise<number> {
  const until = Date.now() + 5000;
  await new Promise<void>((resolve, reject) => {
    const attempt = (port: number) => {
      const failed = (e: NodeJS.ErrnoException) => {
        if (e.code !== "EADDRINUSE" && e.code !== "EACCES") reject(e);
        else if (exact) {
          if (Date.now() < until) setTimeout(() => attempt(port), 50);
          else reject(e);
        } else if (port < from + 200) attempt(port + 1);
        else reject(e);
      };
      s.once("error", failed);
      s.listen(port, "127.0.0.1", () => {
        s.off("error", failed);
        resolve();
      });
    };
    attempt(from);
  });
  s.on("error", (e) => console.error("[share]", e.message));
  return (s.address() as { port: number }).port;
}
