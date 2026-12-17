// The person's own API for sharing Drive folders (main server, /api/drive-shares; registered in server/main.ts):
// the Drive settings list the shares, make one (and send its invite at once), change what a guest may do, take one
// away, set an override over one address at one path, and set the share server up over the internet
// (server/share/funnel.ts). These are the owner's routes: main.ts lets them through only from this computer's own
// page or a paired phone (its refused(), the same check as the rest of the API and Drive's routes), and the setup —
// which opens pages and changes Tailscale on the computer — is this computer's alone, like the phone's
// (server/remote.ts). Invites and sign-in codes go through Gmail when an account that can send is connected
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
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { recordActivity } from "../drive/activity";
import { canonicalRel, segments } from "../drive/safe";
import { settings as driveSettings } from "../drive/store";
import { gmailAccounts, sendMail } from "../google";
import type { ShareRecord } from "../../shared/drive-share";
import { funnelState, pauseSharing, startFunnelSetup, stopSharing, tailscaleStatus } from "./funnel";
import { setThemeSource } from "./page";
import { readSettings } from "../store";
import { lockedLow } from "../locked";
import { sharingState } from "./state";
import {
  createShare,
  listKnown,
  listShares,
  ports,
  removeShare,
  resetUploads,
  uploadUsage,
  sendInvite,
  setSendMail,
  setShareAccess,
  shareOf,
  sharesChanged,
  sharesDamaged,
  shareTarget,
  startShareServer,
} from "./server";
import {
  cleanEmail,
  closedAbove,
  covers,
  driveRoot,
  EMAIL_RE,
  listOverrides,
  overrideAt,
  removeOverride,
  setOverride,
  shareableFolder,
} from "./store";
import { addLink, listLinks, revokeLink, type AppLinkView } from "./applinks";
import { ownerShare } from "./access";
import { appLinkUrl } from "./mail";

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A share as the settings show it: what it is, with the folder's (or the file's) name and, when the drive or the
 *  thing isn't there any more, what's wrong with it (the share then answers with that on every guest request). */
function shareView(s: ShareRecord) {
  let name = "",
    problem = "";
  try {
    name = path.basename(shareTarget(s).full);
  } catch (e) {
    problem = (e as Error).message;
  }
  if (!name) {
    const d = driveSettings().drives.find((x) => x.id === s.drive);
    name = d?.name || path.basename(s.rel);
  }
  return { ...s, name, problem };
}

/** A link for apps as the settings show it: whose ("" the owner's), the folder's name and where it is (the drive's name
 *  and the path in it), and what's wrong with it when it opens nothing now. */
function appLinkView(l: AppLinkView) {
  const driveName = (id: string) => driveSettings().drives.find((x) => x.id === id)?.name || "";
  let s: ShareRecord | null = null,
    sub = "",
    problem = "";
  if (l.by) {
    s = shareOf(l.share || "");
    sub = l.rel;
    if (!s) problem = "The share it went through was taken away.";
  } else s = ownerShare(l);
  const at = s ? [s.rel, sub].filter(Boolean).join("/") : l.rel;
  if (s && !problem)
    try {
      shareTarget(s);
    } catch (e) {
      problem = (e as Error).message;
    }
  return {
    ...l,
    role: l.by && l.role !== "view" ? s?.role || "view" : l.role,
    drivePath: at,
    driveId: s?.drive || l.drive || "",
    name: at.split("/").pop() || driveName(s?.drive || l.drive || ""),
    where: [driveName(s?.drive || l.drive || ""), ...at.split("/").filter(Boolean)].join(" › "),
    problem,
  };
}

/** The account mail would go through: the first connected that can send (read-only accounts can't). "" for none. */
const mailAccount = () => gmailAccounts().find((a) => !a.expired && !a.readOnly)?.email || "";

/** Wires Gmail into the share server's mail hook (called once at start, server/main.ts): invites and sign-in codes
 *  go out through the first account that can send. Checked when the mail is handed over, so an account connected or
 *  forgotten since is what counts; with none connected (or one that can only read) the hook says so, the mail isn't
 *  delivered, and the invite's link is still answered with (sendInvite returns it whatever the mail does). */
export function wireShareMail() {
  // (And the look: the guest's page wears the owner's theme — handed over, as the share server reads no settings.)
  setThemeSource(() => readSettings().theme);
  setSendMail(async (mail) => {
    const from = mailAccount();
    if (!from) throw new Error("No Gmail account is connected that can send mail (Settings → Accounts).");
    await sendMail(from, { to: mail.to, subject: mail.subject, text: mail.text });
  });
}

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
    if (p === "/api/drive-shares" && m === "GET") {
      // (?drive=&rel= the shares covering one folder instead of every share: its own (a share of exactly this
      // folder) and the shares of the folders above it that reach into it — each marked `inherited`, with the
      // ancestor's name, and with its `overridden`/`effective` state for this folder: the override that address has
      // here (the one exactly at it, or the deepest above it), else the share's own role. The Manage dialog asks
      // with both; without them, every share, as ever.)
      const qs = new URL(req.url || "/", "http://own").searchParams;
      const drive = qs.get("drive") || "",
        relQ = qs.get("rel");
      if (drive || relQ !== null) {
        if (!drive || relQ === null) throw new HttpError(400, "Which folder? A drive and a path inside it, together.");
        let rel: string;
        try {
          rel = segments(relQ).join("/");
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        const ovs = listOverrides();
        // (The path as the disk spells it, so an override that went along with a folder renamed outside is found.)
        let root = "",
          at = rel;
        try {
          root = driveRoot(drive);
          at = canonicalRel(root, rel);
        } catch {
          /* the drive or the folder is gone */
        }
        const covering = listShares()
          .filter((s) => s.drive === drive && covers(s.rel, rel))
          .map((s) => {
            const v = shareView(s);
            const inherited = segments(s.rel).join("/") !== rel;
            const theirs = ovs.filter((x) => x.email === s.email),
              o = overrideAt(theirs, drive, root, at);
            // (Closed by a folder above: it can't be opened here, only there.)
            const shut = closedAbove(theirs, drive, root, at);
            return {
              ...v,
              ...(shut
                ? {
                    closedBy:
                      segments(shut.rel).pop() || driveSettings().drives.find((x) => x.id === shut.drive)?.name || "",
                  }
                : {}),
              inherited,
              ancestor: inherited ? v.name : "",
              overridden: !!o,
              effective: o ? o.role : s.role,
              effectiveMay: o ? (o.role === "none" ? [] : o.may || []) : s.may || [],
            };
          });
        return (
          json(200, {
            shares: covering,
            known: listKnown(),
            funnel: funnelState(),
            mail: { connected: !!mailAccount(), account: mailAccount() },
            tailscale: await tailscaleStatus(),
          }),
          true
        );
      }
      const damaged = sharesDamaged();
      return (
        json(200, {
          damaged,
          locked: lockedLow(),
          shares: damaged ? [] : listShares().map(shareView),
          applinks: damaged ? [] : listLinks().map(appLinkView),
          uploads: uploadUsage(),
          known: listKnown(),
          funnel: funnelState(),
          mail: { connected: !!mailAccount(), account: mailAccount() },
          tailscale: await tailscaleStatus(),
        }),
        true
      );
    }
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
    // Overrides over the shares (server/share/store.ts): what one address gets at one path, apart from the shares —
    // "view"/"upload" replace the shares' union there, "none" removes access. One per (drive, path, address); the
    // same one again only changes its role, and taking it away is back to the shares alone.
    if (p === "/api/drive-shares/overrides" && (m === "PUT" || m === "PATCH")) {
      const b = await body();
      const o = setOverride({
        drive: String(b?.drive || ""),
        rel: b?.rel === undefined || b?.rel === null ? "" : String(b.rel),
        email: b?.email,
        role: b?.role,
        may: b?.may,
      });
      recordActivity({
        drive: o.drive,
        rel: o.rel,
        what: "override",
        detail: `${o.email}: ${o.role}${o.may?.length ? ` + ${o.may.join(", ")}` : ""}`,
      });
      return (json(200, { override: o }), true);
    }
    if (p === "/api/drive-shares/overrides" && m === "DELETE") {
      const qs = new URL(req.url || "/", "http://own").searchParams;
      if (!removeOverride(qs.get("drive") || "", qs.get("rel") ?? "", qs.get("email")))
        throw new HttpError(404, "That override isn't here (any more).");
      recordActivity({
        drive: qs.get("drive") || "",
        rel: qs.get("rel") ?? "",
        what: "override",
        detail: `${cleanEmail(qs.get("email"))}: inheritance`,
      });
      return (json(200, { ok: true }), true); // (Its guest's next request answers with the shares alone.)
    }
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
      return (json(200, { ok: true }), true); // (Its guests are refused on their next request, server/share/store.ts.)
    }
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
