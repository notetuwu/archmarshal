// Drive's requests (server/drive/routes.ts), what its file types are called, and sizes and dates as the page shows them.
import { api, post } from "../api";
import { formatDateTime, formatNumber } from "../i18n/format";
import i18n from "i18next";
import type { DriveEntry } from "../../shared/drive";

export const get = <T,>(path: string) => api<T>(`/api/drive${path}`);
export const send = <T,>(path: string, body: unknown = {}) => post<T>(`/api/drive${path}`, body);
export const del = <T,>(path: string) => api<T>(`/api/drive${path}`, { method: "DELETE" });
export const q = (drive: string) => `?drive=${encodeURIComponent(drive)}`;

/** One upload into a folder, with its progress (0..1) as it goes; the file is the request's body. */
export function upload(drive: string, dir: string, file: File, onProgress: (frac: number) => void): Promise<{ name: string; size: number }> {
  return new Promise((ok, bad) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/drive/upload?drive=${encodeURIComponent(drive)}&dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let d: { error?: string; name: string; size: number } | null = null;
      try { d = JSON.parse(xhr.responseText); } catch { /* no answer */ }
      if (xhr.status >= 400 || !d) bad(new Error(d?.error || `${xhr.status} ${xhr.statusText}`)); else ok(d);
    };
    xhr.onerror = () => bad(new Error(xhr.statusText || "Network error"));
    xhr.send(file);
  });
}

export const fileUrl = (drive: string, p: string, download?: string) => `/api/drive/file?drive=${encodeURIComponent(drive)}&path=${encodeURIComponent(p)}${download ? `&download=${encodeURIComponent(download)}` : ""}`;
export const thumbUrl = (drive: string, p: string) => `/api/drive/thumb?drive=${encodeURIComponent(drive)}&path=${encodeURIComponent(p)}`;

/** A size as a file manager writes it ("" for a folder). */
export function fmtSize(n: number): string {
  if (n < 0) return "";
  if (n < 1024) return `${formatNumber(n)} B`;
  if (n < 1024 ** 2) return `${formatNumber(Math.round(n / 1024))} kB`;
  if (n < 1024 ** 3) return `${formatNumber(n / 1024 ** 2, { maximumFractionDigits: 1 })} MB`;
  return `${formatNumber(n / 1024 ** 3, { maximumFractionDigits: 2 })} GB`;
}
export const fmtWhen = (ms: number) => (ms ? formatDateTime(ms) : "");

export const extOf = (name: string) => (name.includes(".") && !name.startsWith(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

/** What a file is called in the Type column and in Properties, by its ending ("TypeScript React file", "JPG image"). */
export function typeName(e: Pick<DriveEntry, "name" | "dir" | "kind">): string {
  if (e.dir) return i18n.t("drive:types.folder");
  const ext = extOf(e.name), EXT = ext.toUpperCase();
  switch (ext) {
    case "md": case "markdown": case "mdx": return i18n.t("drive:types.markdown");
    case "txt": case "log": return i18n.t("drive:types.text");
    case "json": case "jsonc": return i18n.t("drive:types.json");
    case "html": case "htm": return i18n.t("drive:types.html");
    case "css": return i18n.t("drive:types.css");
    case "yml": case "yaml": return i18n.t("drive:types.yaml");
    case "ts": case "mts": case "cts": return i18n.t("drive:types.ts");
    case "tsx": return i18n.t("drive:types.tsx");
    case "js": case "mjs": case "cjs": return i18n.t("drive:types.js");
    case "jsx": return i18n.t("drive:types.jsx");
    case "py": return i18n.t("drive:types.py");
    case "sh": case "bat": case "ps1": case "cmd": return i18n.t("drive:types.shell");
    case "pdf": return i18n.t("drive:types.pdf");
  }
  if (e.kind === "image") return i18n.t("drive:types.image", { ext: EXT });
  if (e.kind === "video") return i18n.t("drive:types.video", { ext: EXT });
  if (["mp3", "wav", "ogg", "m4a", "flac"].includes(ext)) return i18n.t("drive:types.audio", { ext: EXT });
  return ext ? i18n.t("drive:types.other", { ext: EXT }) : i18n.t("drive:types.file");
}
