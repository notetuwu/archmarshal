// The person's own API for sharing Drive folders (main server, /api/drive-shares; registered in server/main.ts):
// the Drive settings list the shares, make one (and send its invite at once), change what a guest may do, take one
// away, set an override over one address at one path, and set the share server up over the internet
// (server/share/funnel/). These are the owner's routes: main.ts lets them through only from this computer's own
// page or a paired phone (its refused(), the same check as the rest of the API and Drive's routes), and the setup —
// which opens pages and changes Tailscale on the computer — is this computer's alone, like the phone's
// (server/remote/). Invites and sign-in codes go through Gmail when an account that can send is connected
// (wireShareMail, called once at start); without one nothing is sent and the invite's link is still answered with,
// to copy or pass on by hand.
//
//   GET    /api/drive-shares                       → { shares, uploads, known, funnel, mail, tailscale }
//          (?drive=&rel=  the shares covering that folder instead: its own, and the shares of the folders above it
//          that reach into it — each with `inherited`, the ancestor's `name`, and its `overridden`/`effective`
//          (`effectiveMay`) state over the folder: an override for that address here, else the share's own role
//          and powers; what the dialog shows)
//   POST   /api/drive-shares   { drive, rel, email | emails, role, may? }  → { share, invite, shares, invites }
//          (one address, or several: a share and an invite for each; `share`/`invite` are the first of them.
//          `may`: what else the guest may do, of "delete", "rename", "move", "mkdir"; none unless named)
//   PATCH  /api/drive-shares/:id   { role?, may? }            → { share }   (what isn't named stays)
//   DELETE /api/drive-shares/:id                             → { ok }   (its guests are refused on their next request)
//   PUT    /api/drive-shares/overrides   { drive, rel, email, role, may? }  → { override }
//          (an override over one address at one path: "view"/"upload", with its `may`, replace the shares' union
//          there, "none" removes access; one per (drive, path, address))
//   PATCH  /api/drive-shares/overrides   { drive, rel, email, role, may? }  → { override }   (the same)
//   DELETE /api/drive-shares/overrides?drive=&rel=&email=     → { ok }   (back to the shares alone)
//   POST   /api/drive-shares/reset-uploads { email }         → { ok }   a guest may upload a full day's worth again
//   POST   /api/drive-shares/applinks { drive, rel, role, label? }  → { link, applink }   a link for apps to a folder,
//          acting as a share of it with no address ("view" or "upload"); the link is the public address's, shown once
//   DELETE /api/drive-shares/applinks/:id                    → { ok }   any link for apps, the owner's or a guest's, revoked
//          (GET /api/drive-shares lists them all as `applinks`)
//   POST   /api/drive-shares/setup                          → { funnel }          (this computer only; resumes too)
//   POST   /api/drive-shares/pause                          → { funnel }   nobody outside gets in until it's resumed
//   POST   /api/drive-shares/stop                           → { funnel }   the same, and every share is gone
//
// The parts: list.ts (the list), shares.ts, links.ts and overrides.ts (the changes, and the setup), views.ts (what
// the settings are shown), mail.ts (the mail hook).
import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpError, type Ctx } from "./views";
import { listRoute } from "./list";
import { oneShareRoutes, shareRoutes } from "./shares";
import { linkRoutes } from "./links";
import { overrideRoutes } from "./overrides";
export { wireShareMail } from "./mail";

/** The route groups, asked in turn: the first that knows the request answers it. */
const GROUPS = [listRoute, shareRoutes, linkRoutes, overrideRoutes, oneShareRoutes];

/** /api/drive-shares…: false when it isn't one of them. `local`: the request is this computer's own page (the setup
 *  is its alone; the rest a paired phone may also use, like Drive's routes). */
export async function handleDriveShares(
  req: IncomingMessage,
  res: ServerResponse,
  p: string,
  local: boolean,
  body: () => Promise<any>,
): Promise<boolean> {
  if (p !== "/api/drive-shares" && !p.startsWith("/api/drive-shares/")) return false;
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(b));
  };
  const m = req.method || "GET";
  try {
    const c: Ctx = { req, p, m, local, body, json };
    for (const group of GROUPS) if (await group(c)) return true;
    throw new HttpError(404, "Not found.");
  } catch (e) {
    if (res.headersSent || res.writableEnded) {
      res.end();
      return true;
    }
    const err = e as Error & { status?: number };
    const status = e instanceof HttpError ? e.status : err.status === 400 || err.status === 409 ? err.status : 500;
    if (status === 500) console.error("[drive-shares]", e);
    json(status, { error: err.message || String(e) });
    return true;
  }
}
