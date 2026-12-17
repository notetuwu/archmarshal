// How Drive writes sizes, dates and what a file is ("TypeScript React file", "JPG image") on the page.
import { formatDateTime, formatNumber } from "../../i18n/format";
import i18n from "i18next";
import type { DriveEntry } from "../../../shared/drive";

/** A size as a file manager writes it ("" for a folder). */
export function fmtSize(n: number): string {
  if (n < 0) return "";
  if (n < 1024) return `${formatNumber(n)} B`;
  if (n < 1024 ** 2) return `${formatNumber(Math.round(n / 1024))} kB`;
  if (n < 1024 ** 3) return `${formatNumber(n / 1024 ** 2, { maximumFractionDigits: 1 })} MB`;
  return `${formatNumber(n / 1024 ** 3, { maximumFractionDigits: 2 })} GB`;
}
export const fmtWhen = (ms: number) => (ms ? formatDateTime(ms) : "");

const AUDIO = new Set(["mp3", "wav", "ogg", "m4a", "flac"]);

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
  if (AUDIO.has(ext)) return i18n.t("drive:types.audio", { ext: EXT });
  return ext ? i18n.t("drive:types.other", { ext: EXT }) : i18n.t("drive:types.file");
}
