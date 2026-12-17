// What every route of the API shares: answering with JSON, reading a request's body, and who may ask at all.
import http from "node:http";
import { deviceOf, isLocalHost } from "../remote";

export type Req = http.IncomingMessage;
export type Res = http.ServerResponse;
/** One group of routes: true when it answered the request, false to let the next group look at it. */
export type Routes = (req: Req, res: Res, url: URL) => Promise<boolean>;

/** Answers with JSON (and says it answered, for the route groups). */
export const json = (res: Res, status: number, body: unknown): true => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
  return true;
};
export async function body(req: Req): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 40e6) throw new Error("Too large");
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** The API can spend money (API keys) and reads private chats: it only answers this computer's own pages. */
export function refused(req: Req) {
  // (Another address: a paired phone, through Tailscale, while phone access is on (remote.ts). Nothing else.)
  if (!isLocalHost(req)) return !deviceOf(req);
  const origin = req.headers.origin;
  // (A previewed page is sandboxed, so what it loads itself (module scripts, fetch, fonts) comes with the origin
  // "null": that may read the files of the previewed folder, and nothing else.)
  if (origin === "null" && req.method === "GET" && (req.url || "").startsWith("/api/code/site/")) return false;
  return !!origin && !LOCAL.test(origin.replace(/^https?:\/\//, ""));
}
/** A request the person's own page made: the browser says where it comes from by itself; a model's command or an
 *  app's server calling the API doesn't (what only the person may set, a project's test command, needs this). */
export const fromPage = (req: Req) =>
  !!req.headers.origin && !refused(req) && req.headers["sec-fetch-site"] === "same-origin";
