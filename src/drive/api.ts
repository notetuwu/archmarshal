// Drive's requests (server/drive/routes.ts and, for sharing with other people, server/share/api.ts), what its file
// types are called, and sizes and dates as the page shows them.
import { api, post, put } from "../api";
import { formatDateTime, formatNumber } from "../i18n/format";
import i18n from "i18next";
import type { DriveActivityEvent, DriveEntry } from "../../shared/drive";
import type { GuestPower, OverrideRole, ShareRecord, ShareRole } from "../../shared/drive-share";

export const get = <T>(path: string) => api<T>(`/api/drive${path}`);
export const send = <T>(path: string, body: unknown = {}) => post<T>(`/api/drive${path}`, body);
export const del = <T>(path: string) => api<T>(`/api/drive${path}`, { method: "DELETE" });
export const q = (drive: string) => `?drive=${encodeURIComponent(drive)}`;

// The sidebar's description, activity and "opened" (server/drive/notes.ts and activity.ts, via routes.ts).
/** One item's description: its text and when it was last saved ("" and 0 when there is none). */
export const noteGet = (drive: string, rel: string) =>
  get<{ text: string; updated: number }>(`/notes${q(drive)}&rel=${encodeURIComponent(rel)}`);
/** Saves one item's description (at most 2,000 characters; the server refuses more). */
export const notePut = (drive: string, rel: string, text: string) =>
  put<{ ok: true; updated: number }>(`/api/drive/notes?drive=${encodeURIComponent(drive)}`, { rel, text });
/** What happened to one item: newest first, capped; with `subtree`, a folder's own history and everything under it.
 *  `lastOpened` is when the item itself was last opened (0 when it never was), whatever the list holds. */
export const activityGet = (drive: string, rel: string, subtree: boolean) =>
  get<{ events: DriveActivityEvent[]; lastOpened: number }>(
    `/activity${q(drive)}&rel=${encodeURIComponent(rel)}&subtree=${subtree ? "1" : "0"}`,
  );

// The colours folders wear (server/drive/folder-colours.ts, via routes.ts).
/** Every folder colour of one drive: { rel: "#rrggbb" }; a folder with no entry wears its own colour. */
export const folderColoursGet = (drive: string) =>
  get<{ colours: Record<string, string> }>(`/folder-colours${q(drive)}`);
/** Gives a folder its colour (a hex string). */
export const folderColourPut = (drive: string, rel: string, color: string) =>
  put<{ ok: true }>("/api/drive/folder-colours", { drive, rel, color });
/** Takes a folder's colour away: it wears its own again. */
export const folderColourDel = (drive: string, rel: string) =>
  api<{ ok: true }>(`/api/drive/folder-colours${q(drive)}&rel=${encodeURIComponent(rel)}`, { method: "DELETE" });

const openedAt = new Map<string, number>();
/** Says the page opened or previewed a file (the activity's "open", and its "Last opened"). Once per opening —
 *  a file opened or previewed again within a few seconds is not said again, and no render says it at all. */
export function recordOpened(drive: string, rel: string) {
  const key = `${drive}|${rel}`,
    now = Date.now();
  if (now - (openedAt.get(key) || 0) < 10_000) return;
  openedAt.set(key, now);
  void post("/api/drive/opened", { drive, rel }).catch(() => {
    /* the trace is worth less than the opening */
  });
}

/** One upload into a folder, with its progress (0..1) as it goes; the file is the request's body. */
export function upload(
  drive: string,
  dir: string,
  file: File,
  onProgress: (frac: number) => void,
): Promise<{ name: string; size: number }> {
  return new Promise((ok, bad) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `/api/drive/upload?drive=${encodeURIComponent(drive)}&dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(file.name)}`,
    );
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let d: { error?: string; name: string; size: number } | null = null;
      try {
        d = JSON.parse(xhr.responseText);
      } catch {
        /* no answer */
      }
      if (xhr.status >= 400 || !d) bad(new Error(d?.error || `${xhr.status} ${xhr.statusText}`));
      else ok(d);
    };
    xhr.onerror = () => bad(new Error(xhr.statusText || "Network error"));
    xhr.send(file);
  });
}

// Sharing a folder with other people (server/share/api.ts, /api/drive-shares — not under /api/drive).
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
/** An override over one address at one path (server/share/store.ts): "view"/"upload" replace the shares' union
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

export const fileUrl = (drive: string, p: string, download?: string) =>
  `/api/drive/file?drive=${encodeURIComponent(drive)}&path=${encodeURIComponent(p)}${download ? `&download=${encodeURIComponent(download)}` : ""}`;
export const thumbUrl = (drive: string, p: string) =>
  `/api/drive/thumb?drive=${encodeURIComponent(drive)}&path=${encodeURIComponent(p)}`;
/** A picture as the viewer shows it: the file itself, or — HEIC/HEIF, which no browser here shows — the server's JPEG of
 *  it (server/drive/heic.ts). Downloads stay the original. */
export const viewUrl = (drive: string, p: string) =>
  /\.(heic|heif)$/i.test(p) ? `${thumbUrl(drive, p)}&full=1` : fileUrl(drive, p);

/** A size as a file manager writes it ("" for a folder). */
export function fmtSize(n: number): string {
  if (n < 0) return "";
  if (n < 1024) return `${formatNumber(n)} B`;
  if (n < 1024 ** 2) return `${formatNumber(Math.round(n / 1024))} kB`;
  if (n < 1024 ** 3) return `${formatNumber(n / 1024 ** 2, { maximumFractionDigits: 1 })} MB`;
  return `${formatNumber(n / 1024 ** 3, { maximumFractionDigits: 2 })} GB`;
}
export const fmtWhen = (ms: number) => (ms ? formatDateTime(ms) : "");

export const extOf = (name: string) =>
  name.includes(".") && !name.startsWith(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";

/** What a file is called in the Type column and in the sidebar's facts, by its ending ("TypeScript React file", "JPG image"). */
export function typeName(e: Pick<DriveEntry, "name" | "dir" | "kind">): string {
  if (e.dir) return i18n.t("drive:types.folder");
  const ext = extOf(e.name),
    EXT = ext.toUpperCase();
  switch (ext) {
    case "md":
    case "markdown":
    case "mdx":
      return i18n.t("drive:types.markdown");
    case "txt":
    case "log":
      return i18n.t("drive:types.text");
    case "json":
    case "jsonc":
      return i18n.t("drive:types.json");
    case "html":
    case "htm":
      return i18n.t("drive:types.html");
    case "css":
      return i18n.t("drive:types.css");
    case "yml":
    case "yaml":
      return i18n.t("drive:types.yaml");
    case "ts":
    case "mts":
    case "cts":
      return i18n.t("drive:types.ts");
    case "tsx":
      return i18n.t("drive:types.tsx");
    case "js":
    case "mjs":
    case "cjs":
      return i18n.t("drive:types.js");
    case "jsx":
      return i18n.t("drive:types.jsx");
    case "py":
      return i18n.t("drive:types.py");
    case "sh":
    case "bat":
    case "ps1":
    case "cmd":
      return i18n.t("drive:types.shell");
    case "pdf":
      return i18n.t("drive:types.pdf");
  }
  if (e.kind === "image") return i18n.t("drive:types.image", { ext: EXT });
  if (e.kind === "video") return i18n.t("drive:types.video", { ext: EXT });
  if (["mp3", "wav", "ogg", "m4a", "flac"].includes(ext)) return i18n.t("drive:types.audio", { ext: EXT });
  return ext ? i18n.t("drive:types.other", { ext: EXT }) : i18n.t("drive:types.file");
}

// Links for apps (server/share/applinks.ts): a link a program such as the trip planner reads one folder with.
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
