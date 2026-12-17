// How Strata's state and downloads are said, the same in every view (Settings' list of local models and Strata's page,
// the model menu, the line above a chat's box). The state itself comes from the server (shared/strata.ts).
import i18n from "i18next";
import type { StrataDownload, StrataStatus } from "../shared/strata";
import { formatNumber } from "./i18n/format";

/** Gigabytes, one decimal from 10 GB on, else two. */
export const gbs = (n: number) =>
  formatNumber(n / 1e9, { minimumFractionDigits: n >= 1e10 ? 1 : 2, maximumFractionDigits: n >= 1e10 ? 1 : 2 });
/** A share as a percentage: one decimal under 10%. */
export const pct = (p: number) =>
  formatNumber(p / 100, {
    style: "percent",
    maximumFractionDigits: p < 10 ? 1 : 0,
    minimumFractionDigits: p < 10 ? 1 : 0,
  });
/** Bytes a second as MB/s: one decimal under 10. */
export const mbs = (n: number) => formatNumber(n / 1e6, { maximumFractionDigits: n < 1e7 ? 1 : 0 });
/** Time left, said short. */
export const left = (secs: number) =>
  secs >= 5400
    ? i18n.t("settings:strata.left.hours", { hours: Math.floor(secs / 3600), minutes: Math.round((secs % 3600) / 60) })
    : secs >= 90
      ? i18n.t("settings:strata.left.minutes", { minutes: Math.round(secs / 60) })
      : i18n.t("settings:strata.left.minute");
/** How far a download is, 0 to 100. */
export const share = (d: StrataDownload) => (d.total ? Math.min(100, (d.done / d.total) * 100) : 0);

/** "24.8 of 58.4 GB · 7 MB/s · 78 min left" (and "limited to 10 MB/s" when a limit holds it back). */
export function downloadLine(d: StrataDownload): string {
  const parts = [i18n.t("settings:strata.dl.of", { done: gbs(d.done), total: gbs(d.total) })];
  if (d.paused) parts.push(i18n.t("settings:strata.dl.paused"));
  else if (d.rate > 0) {
    parts.push(i18n.t("settings:strata.dl.rate", { rate: mbs(d.rate) }));
    if (d.left > 0) parts.push(i18n.t("settings:strata.dl.left", { left: left(d.left) }));
  } else parts.push(i18n.t("settings:strata.dl.measuring"));
  if (d.limit && !d.paused) parts.push(i18n.t("settings:strata.dl.limited", { rate: mbs(d.limit) }));
  return parts.join(" · ");
}

/** The state in a few words, and its dot: "Running qwen4-35b-a3b-balanced" (up), "Downloading … · 42%", "Not running". */
export function stateWords(s: StrataStatus): { text: string; tone: "up" | "down" | "busy" | "" } {
  const model = s.model;
  switch (s.state) {
    case "running":
      return {
        text: model ? i18n.t("settings:strata.now.running", { model }) : i18n.t("settings:strata.now.runningUnnamed"),
        tone: "up",
      };
    case "downloading":
      return {
        text: i18n.t("settings:strata.now.downloading", { model }) + (s.download ? ` · ${pct(share(s.download))}` : ""),
        tone: "busy",
      };
    case "paused":
      return {
        text: i18n.t("settings:strata.now.paused") + (s.download ? ` · ${pct(share(s.download))}` : ""),
        tone: "",
      };
    case "starting":
      return {
        text: model ? i18n.t("settings:strata.now.starting", { model }) : i18n.t("settings:strata.now.startingUnnamed"),
        tone: "busy",
      };
    case "stopping":
      return { text: i18n.t("settings:strata.now.stopping"), tone: "busy" };
    case "failed":
      return { text: i18n.t("settings:strata.now.failed", { model }), tone: "down" };
    case "absent":
      return { text: i18n.t("settings:strata.now.absent"), tone: "" };
    default:
      return { text: s.game ? i18n.t("settings:strata.now.game") : i18n.t("settings:strata.now.off"), tone: "" };
  }
}
