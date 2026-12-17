// The files the front serves: the built guest page and its assets, the types files are sent as, and the rules a
// browser keeps them to (Content-Security-Policy).
import path from "node:path";
export const TYPES: Record<string, string> = {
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
export const DIST = () =>
  process.env.PORTAL_DIST ? path.resolve(process.env.PORTAL_DIST) : path.join(process.cwd(), "dist");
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
export function staticFile(p: string): { file: string; headers: Record<string, string> } | null {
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
export const FILE_CSP =
  "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
/** The guest's page: only its own scripts (the built page has no inline ones), its own requests, frames of its own
 *  files (a PDF), and never framed by anyone. */
export const PAGE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
