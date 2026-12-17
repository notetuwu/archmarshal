// The checks every guest request goes through first (its host, its Origin, where the browser says it comes from),
// and a small JSON body read with a limit.
import type { IncomingMessage } from "node:http";
export const no = (status: number, message: string) => Object.assign(new Error(message), { status });

/** Only this server's own address may ask: an Origin from anywhere else is refused, whatever cookie it carries
 *  (the same rule the paired phones go by, server/remote/). The address it answers at is the host the request came
 *  to, or the public one it's published at (mail.ts's setPublicBase, once it's behind a proxy over the internet). */
export function ownOrigin(req: IncomingMessage, base: string): boolean {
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
export function ownHost(req: IncomingMessage): boolean {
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
export function crossSite(req: IncomingMessage, p: string): boolean {
  if (String(req.headers["sec-fetch-site"] || "") !== "cross-site") return false;
  const opened =
    req.method === "GET" &&
    req.headers["sec-fetch-mode"] === "navigate" &&
    req.headers["sec-fetch-dest"] === "document";
  return !(opened && (p === "/" || p === "/app" || p.startsWith("/inv/")));
}

export async function readJson(req: IncomingMessage, max = 4 * 1024): Promise<any> {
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
