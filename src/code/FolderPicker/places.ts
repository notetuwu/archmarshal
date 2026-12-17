// What the folder picker shows beside the names: which icon a place gets, and when a folder was changed.
import { Cloud, Download, FileText, Folder, HardDrive, House, Images, Monitor, type LucideIcon } from "lucide-react";
import type { FolderList, Place } from "../../../shared/code";
import { formatWhen } from "../../i18n/format";

/** What the server adds to a folder's listing for the picker (shared/code.ts, "Added later"). */
export type Listing = Omit<FolderList, "folders"> & {
  folders: { name: string; path: string; modified?: number }[];
  files?: { name: string; path: string; size?: number; modified?: number }[];
};
export const placeIcon = (p: Place): LucideIcon =>
  p.kind === "home"
    ? House
    : p.kind === "drive"
      ? HardDrive
      : /^desktop$/i.test(p.name)
        ? Monitor
        : /^documents$/i.test(p.name)
          ? FileText
          : /^(pictures|photos)$/i.test(p.name)
            ? Images
            : /^downloads$/i.test(p.name)
              ? Download
              : /onedrive|dropbox|icloud|google drive/i.test(p.name)
                ? Cloud
                : Folder;
export const same = (a: string, b: string) =>
  a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
export const when = (ms?: number) => (ms ? formatWhen(ms) : "");
