// How the sidebar's Activity tab (ActivityTab.tsx) words an event: what happened, its icon, the guest who did it,
// and the day it's under.
import type { TFunction } from "i18next";
import { Ban, Eye, FolderInput, FolderPlus, Pencil, Share2, TextQuote, Trash2, Upload } from "lucide-react";
import type { DriveActivityEvent } from "../../../shared/drive";
import { formatDate } from "../../i18n/format";

export const whatOf = (t: TFunction<"drive">, a: DriveActivityEvent) => {
  switch (a.what) {
    case "upload":
      return t("activity.upload");
    case "update":
      return t("activity.update");
    case "delete":
      return t("activity.delete");
    case "rename":
      return a.detail ? t("activity.rename", { name: a.detail }) : t("activity.renamed");
    case "move":
      return a.detail ? t("activity.moveFrom", { folder: a.detail }) : t("activity.move");
    case "mkdir":
      return t("activity.mkdir");
    case "share":
      return t("activity.share", { email: a.detail });
    case "unshare":
      return t("activity.unshare", { email: a.detail });
    case "override":
      return t("activity.override");
    case "desc":
      return t("activity.desc");
    case "open":
      return t("activity.open");
    default:
      return a.what;
  }
};
export const iconOf = (what: DriveActivityEvent["what"]) =>
  what === "upload" || what === "update"
    ? Upload
    : what === "delete"
      ? Trash2
      : what === "rename"
        ? Pencil
        : what === "move"
          ? FolderInput
          : what === "mkdir"
            ? FolderPlus
            : what === "share" || what === "override"
              ? Share2
              : what === "unshare"
                ? Ban
                : what === "desc"
                  ? TextQuote
                  : Eye;
export const guestOf = (a: DriveActivityEvent) =>
  a.who.startsWith("guest:") ? a.who.slice(6) : a.who === "me" ? "" : a.who;
// (Days as headings: Today, Yesterday, then the date.)
export const dayOf = (t: TFunction<"drive">, at: number) => {
  const d = new Date(at),
    now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86_400_000);
  return days === 0 ? t("info.today") : days === 1 ? t("info.yesterday") : formatDate(at, { dateStyle: "medium" });
};
