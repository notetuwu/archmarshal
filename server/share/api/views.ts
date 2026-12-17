// Shares and links for apps as the settings show them, the request every route group gets (Ctx), and the error
// a route refuses with.
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { settings as driveSettings } from "../../drive/store";
import type { ShareRecord } from "../../../shared/drive-share";
import { shareOf, shareTarget } from "../server";
import type { AppLinkView } from "../applinks";
import { ownerShare } from "../access";

/** One request to /api/drive-shares…, as every route group gets it. */
export interface Ctx {
  req: IncomingMessage;
  p: string;
  m: string;
  local: boolean;
  body: () => Promise<any>;
  json: (status: number, b: unknown) => void;
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A share as the settings show it: what it is, with the folder's (or the file's) name and, when the drive or the
 *  thing isn't there any more, what's wrong with it (the share then answers with that on every guest request). */
export function shareView(s: ShareRecord) {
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
export function appLinkView(l: AppLinkView) {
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
