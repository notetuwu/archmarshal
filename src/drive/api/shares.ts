// Sharing a folder with other people (server/share/api/, /api/drive-shares — not under /api/drive): what a share
// looks like on the page, and its requests.
import { api, post } from "../../api";
import type { GuestPower, OverrideRole, ShareRecord, ShareRole } from "../../../shared/drive-share";
import type { AppLinkView } from "./applinks";

/** A share as the page shows it. `inherited` and `ancestor` come with shareCovering: a share of a folder above the
 *  one asked about, reaching into it (the ancestor's name, and what it lets the person do is `role`). `overridden`
 *  and `effective` come with it too: an override for that address at the folder asked about (the one exactly at it,
 *  or the deepest above it) — else the share's own role. `closedBy`: the folder above that is closed to them, which
 *  closes this one too. */
export interface ShareView extends ShareRecord {
  name: string;
  problem: string;
  inherited?: boolean;
  ancestor?: string;
  overridden?: boolean;
  effective?: OverrideRole;
  /** What else they may do here (the override's, else the share's). */ effectiveMay?: GuestPower[];
  closedBy?: string;
}
export interface FunnelState {
  setup: {
    step: "check" | "install" | "signin" | "enable" | "verify" | "done" | "failed";
    link?: string;
    error?: string;
  } | null;
  address: string;
  port: number;
  running: boolean;
  /** Set up (it comes back by itself after a restart); paused by the owner; stopped here, with Tailscale yet to confirm that the public address is gone. */
  on: boolean;
  paused: boolean;
  closing: boolean;
}
/** An address an invite has gone to before (server/share/known.ts): for the dialog's autocomplete. */
export interface KnownEmail {
  email: string;
  invited: number;
}
export interface SharesState {
  shares: ShareView[];
  /** Every link for apps, the owner's and the guests' (the list of all shares only). */ applinks?: AppLinkView[];
  /** The list is there but can't be read: nothing is shared, and only Stop sharing helps. */ damaged?: boolean;
  /** Whether Windows' own lock is on the processes strangers reach (null: none started yet). */ locked?:
    boolean | null;
  /** What each guest uploaded over the last day (the list of all shares only). */ uploads?: Record<
    string,
    { files: number; bytes: number }
  >;
  known: KnownEmail[];
  funnel: FunnelState;
  mail: { connected: boolean; account: string };
  tailscale: { installed: boolean; state: string; name: string; funnel: boolean };
}
export interface ShareInvite {
  token: string;
  expires: number;
  link: string;
  sent: boolean;
}
/** A share with its invite: one address of a POST /api/drive-shares (several at once: one of these each). */
export interface ShareMade {
  share: ShareView;
  invite: ShareInvite | null;
}

export const shareList = () => api<SharesState>("/api/drive-shares");
/** The shares covering one folder: its own, and the shares of the folders above it that reach into it (each marked
 *  `inherited`, with the ancestor's `name`). The Manage dialog's Sharing tab shows the two groups. */
export const shareCovering = (drive: string, rel: string) =>
  api<SharesState>(`/api/drive-shares?drive=${encodeURIComponent(drive)}&rel=${encodeURIComponent(rel)}`);
/** Shares a folder with one address (`email`) or several (`emails`); `share`/`invite` are the first of them,
 *  `shares`/`invites` all of them (one share and one invite per address). */
export const shareCreate = (body: {
  drive: string;
  rel: string;
  email?: string;
  emails?: string[];
  role?: ShareRole;
  may?: GuestPower[];
}) => post<ShareMade & { shares: ShareView[]; invites: (ShareInvite | null)[] }>("/api/drive-shares", body);
/** Changes what a share's guest may do: its role, what else (`may`), or both; what isn't given stays. */
export const sharePatch = (id: string, change: { role?: ShareRole; may?: GuestPower[] }) =>
  api<{ share: ShareView }>(`/api/drive-shares/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(change),
  });
export const shareDel = (id: string) =>
  api<{ ok: true }>(`/api/drive-shares/${encodeURIComponent(id)}`, { method: "DELETE" });
/** Lets a guest upload a full day's worth again (Settings → Sharing). */
export const shareResetUploads = (email: string) => post<{ ok: true }>("/api/drive-shares/reset-uploads", { email });
export const shareSetup = () => post<{ funnel: FunnelState }>("/api/drive-shares/setup", {});
/** Nobody outside gets in until it's set up (resumed) again; what's shared stays as it is. */
export const sharePause = () => post<{ funnel: FunnelState }>("/api/drive-shares/pause", {});
/** Off the internet, and every share, invite link and sign-in gone. */
export const shareStop = () => post<{ funnel: FunnelState }>("/api/drive-shares/stop", {});
/** An override over one address at one path (server/share/store/): "view"/"upload" replace the shares' union
 *  there, "none" removes access. One per (drive, path, address) — the same one again only changes its role. */
export const shareOverride = (body: {
  drive: string;
  rel: string;
  email: string;
  role: OverrideRole;
  may?: GuestPower[];
}) =>
  api<{ override: { id: string; drive: string; rel: string; email: string; role: OverrideRole } }>(
    "/api/drive-shares/overrides",
    { method: "PUT", body: JSON.stringify(body) },
  );
/** Takes an override away: the path is back to what the shares alone give. */
export const shareOverrideDel = (drive: string, rel: string, email: string) =>
  api<{ ok: true }>(
    `/api/drive-shares/overrides?drive=${encodeURIComponent(drive)}&rel=${encodeURIComponent(rel)}&email=${encodeURIComponent(email)}`,
    { method: "DELETE" },
  );
