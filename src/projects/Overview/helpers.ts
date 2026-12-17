// What the Overview's parts share: how long ago something was, where a chat stands, the ways the chats can be sorted,
// how many of each are listed, and deleting a chat.
import i18n from "i18next";
import type { ChatRun } from "../../../shared/projects";
import type { LoopState } from "../../../shared/loop";
import { api } from "../../api";
import { loopLine } from "../../loop/loop";
import { formatRelative } from "../../i18n/format";
import type { PChat } from "./types";

/** "now", "5 minutes ago", "yesterday", "3 weeks ago", in the language shown. */
export const agoWords = (at?: number) => (at ? formatRelative(at) : "");

/** Where a chat stands, in a word and a class: what it does, what it needs, or how it ended. */
export function standing(c: PChat, run: ChatRun | undefined, loop: LoopState | undefined, unseen: boolean) {
  const s = run?.state || "idle",
    doing = loop ? loopLine(loop) : s !== "idle" ? run?.doing : "";
  if (s === "working") return { kind: "working", word: i18n.t("projects:overview.status.working"), doing };
  if (s === "waiting") return { kind: "waiting", word: i18n.t("projects:overview.status.waiting"), doing };
  if (s === "error") return { kind: "error", word: i18n.t("projects:overview.status.error"), doing };
  if (c.last?.cut) return { kind: "cut", word: i18n.t("projects:overview.status.cut"), doing: "" };
  if (unseen) return { kind: "new", word: i18n.t("projects:overview.status.new"), doing: "" };
  if (!c.last) return { kind: "empty", word: i18n.t("projects:overview.status.notStarted"), doing: "" };
  return { kind: "done", word: i18n.t("projects:overview.status.done"), doing: "" };
}
/** Whether a chat wants the person: it waits, failed, or was cut off (itself, or a chat it started). */
export const needsYou = (kinds: string[]) => kinds.some((k) => k === "waiting" || k === "error" || k === "cut");

export type Sort = "opened" | "active" | "name";
export const SORTS: Sort[] = ["opened", "active", "name"];
export const sortLabel = (k: Sort) =>
  k === "opened"
    ? i18n.t("projects:overview.sort.opened")
    : k === "active"
      ? i18n.t("projects:overview.sort.active")
      : i18n.t("projects:overview.sort.name");
/** How many of the rest are listed before "Show all"; how many chats and files "Pick up" shows. */
export const REST = 8,
  CARDS = 4,
  FILES = 8;

/** Deletes a chat for good (its data, its copy). */
export const deleteChat = (id: string) => api(`/api/chats/${id}`, { method: "DELETE" });
