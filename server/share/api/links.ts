// The owner's links for apps (made and revoked), and sharing over the internet set up, paused or stopped.
import { recordActivity } from "../../drive/activity";
import { funnelState, pauseSharing, startFunnelSetup, stopSharing } from "../funnel";
import { sharingState } from "../state";
import { ports, sharesChanged, startShareServer } from "../server";
import { shareableFolder } from "../store";
import { addLink, revokeLink } from "../applinks";
import { appLinkUrl } from "../mail";
import { appLinkView, HttpError, type Ctx } from "./views";

/** Links for apps, and the setup. False when the request isn't one of these. */
export async function linkRoutes({ p, m, local, body, json }: Ctx): Promise<boolean> {
  // Links for apps (server/share/applinks.ts): the owner's own, to a folder, as a share of it with no address.
  if (p === "/api/drive-shares/applinks" && m === "POST") {
    const b = await body();
    if (sharingState().paused)
      throw new HttpError(409, "Sharing is paused. Resume it in Settings → Sharing, then make the link.");
    if (!appLinkUrl(""))
      throw new HttpError(
        409,
        "Set up sharing over the internet first (Settings → Sharing): a link for apps works at its public address.",
      );
    if (b?.role !== "view" && b?.role !== "upload" && b?.role !== "edit")
      throw new HttpError(
        400,
        'A link for apps lets a program look ("view"), add files too ("upload"), or also save new versions of .json files ("edit").',
      );
    const f = shareableFolder(b?.drive, b?.rel);
    const made = addLink({ by: "", drive: f.drive, rel: f.rel, role: b.role, fid: f.fid, label: b?.label });
    recordActivity({
      drive: f.drive,
      rel: f.rel,
      what: "share",
      detail: `link for apps${made.link.label ? `: ${made.link.label}` : ""}`,
    });
    if (!ports.share) await startShareServer();
    await sharesChanged(); // (The front may read its folder from now on.)
    return (json(200, { link: appLinkUrl(made.token), applink: appLinkView(made.link) }), true);
  }
  const app = p.match(/^\/api\/drive-shares\/applinks\/([\w-]{1,40})$/);
  if (app && m === "DELETE") {
    if (!revokeLink(app[1])) throw new HttpError(404, "That link isn't here (any more).");
    void sharesChanged();
    return (json(200, { ok: true }), true);
  }
  if (p === "/api/drive-shares/setup" && m === "POST") {
    if (!local) throw new HttpError(403, "This is set on the computer itself.");
    startFunnelSetup(); // (Under way already: its state as it is; otherwise started, and answered with at once.)
    return (json(200, { funnel: funnelState() }), true);
  }
  // (Closing is allowed from a paired phone too: it only ever takes access away. Opening again is the setup.)
  if (p === "/api/drive-shares/pause" && m === "POST") {
    await pauseSharing();
    return (json(200, { funnel: funnelState() }), true);
  }
  if (p === "/api/drive-shares/stop" && m === "POST") {
    await stopSharing();
    return (json(200, { funnel: funnelState() }), true);
  }
  return false;
}
