// Serving the built page from dist/ (`npm start`), and finding a free port to listen on.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { Res } from "./respond";

const ROOT = process.cwd();
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".woff2": "font/woff2",
};
/** No other website may show Archmarshal inside its own page, where a click meant for that page would land here. */
const NOT_FRAMED = { "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "frame-ancestors 'self'" };
export function serveBuilt(pathname: string, res: Res) {
  // (PORTAL_DIST: another built page than ./dist, for trying a build beside the one in use.)
  const dist = process.env.PORTAL_DIST ? path.resolve(process.env.PORTAL_DIST) : path.join(ROOT, "dist");
  let file = path.join(dist, decodeURIComponent(pathname));
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
    file = path.join(dist, "index.html");
  if (!fs.existsSync(file)) {
    res.writeHead(404).end('No built page: run "npm run build" first, or use "npm run dev".');
    return;
  }
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
    ...NOT_FRAMED,
    ...(pathname.startsWith("/assets/") ? { "Cache-Control": "public, max-age=31536000, immutable" } : {}),
  });
  fs.createReadStream(file).pipe(res);
}

/** Listens on `from`, or the next port after it that's free (other projects on this computer use ports too). */
export function listenFree(server: http.Server, from: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (port: number) => {
      const failed = (e: NodeJS.ErrnoException) =>
        e.code === "EADDRINUSE" && port < from + 200 ? attempt(port + 1) : reject(e);
      server.once("error", failed);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", failed);
        resolve(port);
      });
    };
    attempt(from);
  });
}
