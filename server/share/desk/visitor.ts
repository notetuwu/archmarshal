// Who a request is (a guest by their session, or a link for apps) and which of their shares it names.
import { appVisitor, guestOf, type AppVisitor, type Guest } from "../access";
import { COOKIE, cookieIn } from "../tokens";
import type { GuestMay } from "../../../shared/drive-share";
import type { Ask } from "./reply";
export const urlOf = (a: Ask) => new URL(String(a.address), "http://share");
/** The share a request names, if it's theirs. */
export const shareIn = (g: Guest, url: URL) => g.shares.find((x) => x.id === (url.searchParams.get("drive") || ""));
export const NOTHING: GuestMay = { upload: false, delete: false, rename: false, move: false, mkdir: false };
/** What a link for apps may ask: reading and uploads (upload goes by begin()), nothing that changes the folder. */
export const APP_ROUTES = new Set(["/state", "/list", "/children", "/file", "/thumb", "/preview", "/meta"]);
/** A trip file a link for apps may replace (PUT /api/drive/file): at most this large. */
export const UPDATE_MAX = 25 * 1024 * 1024;
/** The share a request names: one of the guest's, or a link's own (by the link's id, the one drive it shows). */
export const pick = (g: Guest, app: AppVisitor | null, url: URL) =>
  app ? (url.searchParams.get("drive") === app.link.id ? app.share : undefined) : shareIn(g, url);
/** Who a request is: the link for apps it carries (its cookies then ignored), else the guest its session signs in. */
export function visitorOf(a: Ask): { g: Guest | null; app: AppVisitor | null } {
  if (a.bearer !== undefined) {
    const app = appVisitor(String(a.bearer));
    return { g: app?.g ?? null, app };
  }
  return { g: guestOf(cookieIn(a.cookie, COOKIE)), app: null };
}
