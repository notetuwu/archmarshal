// Shares made (with their invites), changed and taken away, and a guest's uploads allowed again.
import { recordActivity } from "../../drive/activity";
import { sharingState } from "../state";
import {
  createShare,
  ports,
  removeShare,
  resetUploads,
  sendInvite,
  setShareAccess,
  shareOf,
  sharesChanged,
  startShareServer,
} from "../server";
import { cleanEmail, EMAIL_RE } from "../store";
import { HttpError, shareView, type Ctx } from "./views";

/** Shares made, and a guest's uploads allowed again. False when the request isn't one of these. */
export async function shareRoutes({ p, m, body, json }: Ctx): Promise<boolean> {
  if (p === "/api/drive-shares" && m === "POST") {
    const b = await body();
    if (sharingState().paused)
      throw new HttpError(409, "Sharing is paused. Resume it in Settings → Sharing, then share.");
    // (The share server answers the invite's link, even before Funnel: this computer's address to copy from.)
    if (!ports.share) await startShareServer();
    // (One address as it always was, or several at once: `emails`, or `email`. Every address is checked before
    // any share is made, so a bad one among good ones refuses the whole call and nothing is shared.)
    const many = Array.isArray(b?.emails) ? b.emails : [b?.email];
    const emails = many.map((x: unknown) => cleanEmail(x));
    if (!emails.length || emails.some((e: string) => !EMAIL_RE.test(e)))
      throw new HttpError(400, "That email isn't a valid address.");
    const drive = String(b?.drive || ""),
      rel = String(b?.rel || ""),
      role = b?.role,
      may = b?.may;
    const shares = [],
      invites = [];
    for (const email of new Set<string>(emails)) {
      // one share each (the same address twice is one share, one invite)
      const share = createShare({ drive, rel, email, role, may });
      recordActivity({ drive: share.drive, rel: share.rel, what: "share", detail: share.email });
      shares.push(shareView(share));
      await sharesChanged(); // (Before the invite goes out: the share server may read it from now on.)
      invites.push(await sendInvite(share.id)); // null only when the share vanished between the two — it can't
    }
    return (json(200, { share: shares[0], invite: invites[0], shares, invites }), true);
  }
  // (The owner lets a guest upload a full day's worth again: Settings → Sharing.)
  if (p === "/api/drive-shares/reset-uploads" && m === "POST") {
    const email = cleanEmail((await body())?.email);
    if (!EMAIL_RE.test(email)) throw new HttpError(400, "That email isn't a valid address.");
    resetUploads(email);
    return (json(200, { ok: true }), true);
  }
  return false;
}

/** One share changed or taken away (asked last: its path would also match the routes above). False when the request
 *  isn't one of these. */
export async function oneShareRoutes({ p, m, body, json }: Ctx): Promise<boolean> {
  const one = p.match(/^\/api\/drive-shares\/([\w-]+)$/);
  if (one && m === "PATCH") {
    const b = await body();
    const changed = setShareAccess(one[1], { role: b?.role, may: b?.may });
    if (!changed) throw new HttpError(404, "That share isn't here (any more).");
    recordActivity({
      drive: changed.drive,
      rel: changed.rel,
      what: "override",
      detail: `${changed.email}: ${changed.role}${changed.may?.length ? ` + ${changed.may.join(", ")}` : ""}`,
    });
    return (json(200, { share: shareView(changed) }), true);
  }
  if (one && m === "DELETE") {
    const s = shareOf(one[1]); // (The event names the folder and the address; the share itself is gone after this.)
    if (!removeShare(one[1])) throw new HttpError(404, "That share isn't here (any more).");
    if (s) recordActivity({ drive: s.drive, rel: s.rel, what: "unshare", detail: s.email });
    void sharesChanged();
    return (json(200, { ok: true }), true); // (Its guests are refused on their next request, server/share/store/.)
  }
  return false;
}
