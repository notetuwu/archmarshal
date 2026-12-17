// Links for apps (server/share/applinks.ts): a link a program such as the trip planner reads one folder with.
import { api, post } from "../../api";
import type { ShareRole } from "../../../shared/drive-share";

/** One as it's listed: the owner's (`by` "") or a guest's; where it leads, and what's wrong when it opens nothing now. */
export interface AppLinkView {
  id: string;
  by: string;
  share?: string;
  drive?: string;
  rel: string;
  role?: ShareRole | "edit";
  label: string;
  created: number;
  lastUsed: number;
  name: string;
  where?: string;
  driveId?: string;
  drivePath?: string;
  problem?: string;
}
/** The owner makes one to a folder (Settings → Sharing lists them all, SharesState's `applinks`). */
export const appLinkMake = (body: { drive: string; rel: string; role: ShareRole | "edit"; label: string }) =>
  post<{ link: string; applink: AppLinkView }>("/api/drive-shares/applinks", body);
/** The owner revokes any. */
export const appLinkRevoke = (id: string) =>
  api<{ ok: true }>(`/api/drive-shares/applinks/${encodeURIComponent(id)}`, { method: "DELETE" });
/** A guest's own, on the guest page (the share server's /api/applinks). */
export const guestAppLinks = () => api<{ links: AppLinkView[] }>("/api/applinks");
export const guestAppLinkMake = (body: { drive: string; dir: string; label: string; role?: "view" }) =>
  post<{ link: string; applink: AppLinkView }>("/api/applinks", body);
export const guestAppLinkRevoke = (id: string) =>
  api<{ ok: true }>(`/api/applinks/${encodeURIComponent(id)}`, { method: "DELETE" });
