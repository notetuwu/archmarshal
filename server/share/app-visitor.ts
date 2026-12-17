// A link for apps as a visitor of the share server (access.ts's other kind of guest): the share it goes through and
// the folder its paths are held under; and the owner's own links as shares of their folders.
import { resolve, segments } from "../drive/safe";
import { fidOf, newSeen, overridesOf, sharesWithEmail, shareTarget } from "./store";
import { linkOf, listLinks as listAllLinks, type AppLink, type AppLinkView } from "./applinks";
import type { ShareRecord } from "../../shared/drive-share";
import type { Guest } from "./access";

const no = (status: number, message: string) => Object.assign(new Error(message), { status });
/** A link for apps (applinks.ts) as a visitor: the guest it acts as (the owner's: a share of its folder with no address
 *  and no overrides), the one share it goes through, and the folder inside it (`prefix`) every path of its requests is
 *  under. Read fresh, every request, like guestOf: a guest's link whose share is gone opens nothing, and placeIn keeps
 *  their overrides on it. `who`: what the logs say (never the token). `quota`: whose day of uploads it counts in. Null
 *  when the token isn't one of ours (any more). */
export interface AppVisitor {
  g: Guest;
  link: AppLink;
  share: ShareRecord;
  prefix: string;
  who: string;
  quota: string;
}
export function appVisitor(token: string): AppVisitor | null {
  const link = linkOf(token);
  if (!link) return null;
  if (!link.by) {
    const share = ownerShare(link);
    if (!share) return null;
    return {
      g: { email: "", shares: [share], overrides: [], seen: newSeen() },
      link,
      share,
      prefix: "",
      who: "app:owner",
      quota: "app:owner",
    };
  }
  const shares = sharesWithEmail(link.by),
    share = shares.find((x) => x.id === link.share);
  if (!share || share.file) return null;
  // (Made to look only: everything that lets them do more is left out here, before any route asks what it may.)
  const look = <T extends { role: string; may?: unknown }>(x: T): T =>
    link.role !== "view" || x.role === "none" ? x : { ...x, role: "view", may: undefined };
  return {
    g: { email: link.by, shares: shares.map(look), overrides: overridesOf(link.by).map(look), seen: newSeen() },
    link,
    share: look(share),
    prefix: link.rel,
    who: `app:${link.by}`,
    quota: link.by,
  };
}

/** A path of a link's request, under its folder: its own `..` and the like are refused before it's put there. Every route
 *  takes a link's paths from here, so here a guest's link is held to the folder it was made for: another that took its
 *  name isn't it (the owner's link and a share's own folder are held to theirs by shareTarget). */
export function inLink(app: AppVisitor, given: string | null): string {
  const { link } = app;
  if (link.by && link.rel) {
    let now = "";
    try {
      now = fidOf(resolve(shareTarget(app.share).full, link.rel));
    } catch {
      /* gone */
    }
    if (!link.fid || now !== link.fid) throw no(404, "The folder of this link isn't shared any more.");
  }
  return [...segments(app.prefix), ...segments(given || "")].join("/");
}

/** The owner's link for apps as the share it acts as: its folder, "view" or "upload", no address, nothing more. */
export function ownerShare(link: AppLinkView): ShareRecord | null {
  if (link.by || !link.drive || !link.fid) return null;
  return {
    id: link.id,
    drive: link.drive,
    rel: link.rel,
    email: "",
    role: link.role === "upload" || link.role === "edit" ? "upload" : "view",
    ...(link.role === "edit" ? { may: ["delete" as const] } : {}),
    created: link.created,
    lastSeen: link.lastUsed,
    fid: link.fid,
  };
}
/** Every owner's link for apps as a share (what the front may read, front.ts). */
export const ownerShares = (): ShareRecord[] => listAllLinks().flatMap((l) => ownerShare(l) || []);
