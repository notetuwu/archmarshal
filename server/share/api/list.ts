// GET /api/drive-shares: every share, or (?drive=&rel=) the shares covering one folder with their state there.
import { canonicalRel, segments } from "../../drive/safe";
import { settings as driveSettings } from "../../drive/store";
import { lockedLow } from "../../locked";
import { funnelState, tailscaleStatus } from "../funnel";
import { listKnown, listShares, sharesDamaged, uploadUsage } from "../server";
import { closedAbove, covers, driveRoot, listOverrides, overrideAt } from "../store";
import { listLinks } from "../applinks";
import { mailAccount } from "./mail";
import { appLinkView, HttpError, shareView, type Ctx } from "./views";

/** The list of shares. False when the request isn't one of these. */
export async function listRoute({ req, p, m, json }: Ctx): Promise<boolean> {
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
  return false;
}
