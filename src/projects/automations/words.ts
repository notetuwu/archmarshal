// An automation in words: what starts it, what a step does (also the name of one that has none), how its run went.
import i18n from "i18next";
import type { AutomationDraft, AutomationRun, AutomationStart, AutomationStep } from "../../../shared/automations";
import { ago } from "../../api";
import { folderName } from "../../code/files";

const t = (key: string, o: Record<string, unknown> = {}) => i18n.t(`projects:automations.${key}`, o);

export function startWords(s: AutomationStart): string {
  switch (s.kind) {
    case "command":
      return t("starts.command", { command: s.command });
    case "files":
      return t("starts.files", { path: s.path });
    case "daily":
      return t("starts.daily", { at: s.at });
    case "every":
      return t("starts.every", { count: s.minutes });
    default:
      return t(`starts.${s.kind}`);
  }
}

const short = (path: string) => (path.includes("*") ? path : folderName(path.replace(/[\\/]+$/, "")) || path);
function stepWords(s: AutomationStep): string {
  switch (s.do) {
    case "copy":
    case "move":
      return s.from && s.to ? t(`names.${s.do}`, { from: short(s.from), to: short(s.to) }) : "";
    case "zip":
      return s.from ? t("names.zip", { from: short(s.from) }) : "";
    case "delete":
      return s.path ? t("names.delete", { path: short(s.path) }) : "";
    case "run":
      return s.command;
    default:
      return s.text.trim() ? t("names.script") : "";
  }
}
/** What it's called when the person gives it no name. */
export const nameOf = (a: AutomationDraft) =>
  (a.name.trim() || a.steps.map(stepWords).find(Boolean) || t("names.none")).slice(0, 80);

export const bad = (r?: AutomationRun) => r?.state === "failed" || r?.state === "timeout";
/** How its last run went, and when. */
export const runWords = (r: AutomationRun) =>
  r.state === "running" ? t("ran.running") : t(`ran.${r.state}`, { ago: ago(r.startedAt) });
