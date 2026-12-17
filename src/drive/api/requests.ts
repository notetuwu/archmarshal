// Drive's own requests (server/drive/routes/): listing and changing files, descriptions, activity, folder colours,
// uploads, and the addresses of a file, its thumbnail and what the viewer shows.
import { api, post, put } from "../../api";
import type { DriveActivityEvent } from "../../../shared/drive";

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

export const fileUrl = (drive: string, p: string, download?: string) =>
  `/api/drive/file?drive=${encodeURIComponent(drive)}&path=${encodeURIComponent(p)}${download ? `&download=${encodeURIComponent(download)}` : ""}`;
export const thumbUrl = (drive: string, p: string) =>
  `/api/drive/thumb?drive=${encodeURIComponent(drive)}&path=${encodeURIComponent(p)}`;
/** A picture as the viewer shows it: the file itself, or — HEIC/HEIF, which no browser here shows — the server's JPEG of
 *  it (server/drive/heic.ts). Downloads stay the original. */
export const viewUrl = (drive: string, p: string) =>
  /\.(heic|heif)$/i.test(p) ? `${thumbUrl(drive, p)}&full=1` : fileUrl(drive, p);
