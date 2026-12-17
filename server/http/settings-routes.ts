// Settings (/api/settings), the wallpaper behind the portal, and what the AI side says of itself (limits, usage,
// models).
import fs from "node:fs";
import path from "node:path";
import { listModels } from "../ai";
import { limits, usageNotice } from "../limits";
import { dropProxy } from "../proxy";
import { DATA, readSettings, settingsView, writeSettings } from "../store";
import { type Req, type Res, body, json } from "./respond";
import { wallpaperFile } from "./wallpaper";

export async function settingsRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  if (p === "/api/settings" && method === "GET") return json(res, 200, settingsView());
  if (p === "/api/settings" && method === "PUT") {
    const before = readSettings().apps.map((a) => a.url),
      s = writeSettings(await body(req));
    // An app taken out no longer has a port of its own.
    for (const gone of before.filter((u) => !s.apps.some((a) => a.url === u))) dropProxy(gone);
    return json(res, 200, settingsView(s));
  }
  // The picture behind the portal (Settings → Theme): kept in data/, served back to the page. One per kind (dark and
  // light); setting a new one replaces the old file, whatever its format was.
  if (p === "/api/wallpaper" && method === "POST") {
    const b = await body(req);
    const which = b.which === "light" ? "light" : b.which === "dark" ? "dark" : null;
    const m =
      typeof b.data === "string" ? b.data.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!which || !m)
      return json(res, 400, {
        error: "Send `which` (dark or light) and a `data` URL of a JPEG, PNG, WebP or GIF picture.",
      });
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length || buf.length > 18e6)
      return json(res, 413, { error: "That picture is empty or over 18 MB; pick a smaller one." });
    // The format is what the bytes say, not what they were sent as.
    const kind =
      buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
        ? "jpg"
        : buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
          ? "png"
          : buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP"
            ? "webp"
            : buf
                  .subarray(0, 6)
                  .toString("latin1")
                  .match(/^GIF8[79]a/)
              ? "gif"
              : null;
    if (!kind) return json(res, 400, { error: "That isn't a JPEG, PNG, WebP or GIF picture." });
    for (const ext of ["jpg", "png", "webp", "gif", "view.webp"])
      fs.rmSync(path.join(DATA, `wallpaper-${which}.${ext}`), { force: true });
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(path.join(DATA, `wallpaper-${which}.${kind}`), buf, { mode: 0o600 });
    void wallpaperFile(which, kind); // (its smaller copy made now, before the page asks)
    return json(res, 200, { url: `/api/wallpaper/${which}.${kind}` });
  }
  // (A large one goes smaller and as WebP: wallpaper.ts.)
  const wall = method === "GET" && p.match(/^\/api\/wallpaper\/(dark|light)\.(jpe?g|png|webp|gif)$/);
  if (wall) {
    const f = await wallpaperFile(wall[1] as "dark" | "light", wall[2]);
    if (!f) return json(res, 404, { error: "No picture of that one is kept." });
    res.writeHead(200, {
      "Content-Type": f.type,
      "Content-Length": f.size,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    });
    fs.createReadStream(f.file).pipe(res);
    return true;
  }
  // How much of each connected AI is left (the Claude plan, a Gemini key's limits, OpenRouter's credit).
  if (p === "/api/limits" && method === "GET") return json(res, 200, await limits(url.searchParams.has("fresh")));
  // The warning in the chat's message box while the picked model's usage is critical.
  if (p === "/api/usage" && method === "GET")
    return json(res, 200, { notice: await usageNotice(url.searchParams.get("model") || "").catch(() => null) });
  if (p === "/api/models" && method === "GET") return json(res, 200, await listModels());
  return false;
}
