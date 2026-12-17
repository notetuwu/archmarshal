// The question box's small pieces: how much of the file goes along, a turn of the conversation, the log's height
// (kept), and reading an answer (without what a model thought first; its code blocks).
import type { EditorView } from "@codemirror/view";
import i18n from "i18next";

/** How much of the file around it goes along: lines before and after, and characters at most. */
export const BEFORE_LINES = 80,
  AFTER_LINES = 40,
  BEFORE_CHARS = 6000,
  AFTER_CHARS = 3000,
  CODE_CHARS = 16000;

export type Kind = "selection" | "line" | "function";
export type TurnState = "asking" | "thinking" | "writing" | "done" | "stopped" | "error";
export interface Turn {
  q: string;
  a: string;
  state: TurnState;
  error: string;
  model: string;
  id: string;
  ctrl: AbortController | null;
}

// ---- The log's height, kept ----
export const KEY = "portal-ask-height";
export const MIN_H = 80;
export function savedHeight(view: EditorView) {
  const n = Number(localStorage.getItem(KEY));
  return n >= MIN_H ? n : Math.round(view.defaultLineHeight * 16);
}
export const friendly = (e: unknown) => {
  const m = (e as Error)?.message || String(e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? i18n.t("codeTools:ask.noServer") : m;
};
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** What a model wrote before its answer, between think tags, isn't part of it. */
export const answerOf = (a: string) =>
  a
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, "")
    .replace(/^[\s\S]*?<\/think>/, "")
    .replace(/^\s+/, "");
/** The fenced blocks of an answer (as they'd be drawn): their language and text. */
export function blocksOf(md: string): { lang: string; text: string }[] {
  const out: { lang: string; text: string }[] = [],
    re = /^ {0,3}(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n {0,3}\1[ \t]*$/gm;
  for (let m; (m = re.exec(md));) out.push({ lang: m[2].trim().split(/\s+/)[0] || "", text: m[3] });
  return out;
}
