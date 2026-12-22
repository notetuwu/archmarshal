// Small helpers of the chat: what a message holds, attachments and drafts, and the limits on what's sent.
import type { Picture } from "../../shared/types";
import { splitRefs } from "../code/chatRef";
import { isStep } from "../Trail";
import type { Shown } from "./types";

/** A picture as the data URL an `<img>` takes. */
export const picSrc = (p: Picture) => `data:${p.type};base64,${p.data}`;

/** An answer that got nothing of it: no text and no steps, ended with an error, cut off by the server stopping, or
 *  stopped part way. The message it belongs to gets a Retry button (see `retry`). */
export const noAnswer = (m?: Shown) =>
  !!m &&
  m.role === "assistant" &&
  !m.live &&
  (!!m.cut ||
    (!!m.error && !(m.parts || []).some((p) => p.type === "text" || (isStep(p) && p.type !== "thinking"))) ||
    !(m.parts || []).some((p) => p.type === "text" || isStep(p)) ||
    (m.parts || []).some(
      (p) => isStep(p) && "note" in p && (p.note === "Stopped" || p.note === "Cancelled" || p.note === "Cut off"),
    ));

export const TEXT_FILE =
  /\.(txt|md|markdown|csv|tsv|json|ya?ml|xml|html?|ics|log|ini|toml|js|ts|tsx|jsx|py|css|sql|sh)$/i;
/** A text file goes into the message as a named block; the bubble shows it as a chip (see `split`). */
export const fileBlock = (name: string, text: string) =>
  `\n\n[File: ${name}]\n\`\`\`\n${text.replace(/```/g, "'''")}\n\`\`\``;
export const FILE_BLOCK = /\n*\[File: ([^\]\n]+)\]\n```\n([\s\S]*?)\n```/g;
/** (And the references to files and lines that went along: code/chatRef.tsx.) */
export const split = (text: string) => {
  const { said, refs } = splitRefs(text.replace(FILE_BLOCK, ""));
  return { said: said.trim(), files: [...text.matchAll(FILE_BLOCK)].map((m) => ({ name: m[1], text: m[2] })), refs };
};
/** What a sent message holds after the words typed (its text files, its references to code), as it was sent: kept
 *  when the words are changed (Edit). */
export const restOf = (text: string) => {
  const { said } = split(text),
    at = said ? text.indexOf(said) : 0;
  return at >= 0 ? text.slice(at + said.length) : "";
};
/** A pasted text this long becomes an attachment instead of filling the box: more than 2,000 characters, or more than
 *  40 lines. */
/** A chat's title as the name of a file (the zip of the chat's files): without what a file name can't have. */
export const zipNameOf = (title: string) =>
  title
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60) || "files";
export const longPaste = (t: string) => t.length > 2000 || t.split("\n").length > 40;
export const MOST_FILES = 8,
  MOST_TEXT = 300_000,
  MOST_TYPED = 20_000;

/** A chat's unsent words, kept in the browser by chat (a new chat by where it's written); an empty box keeps nothing. */
export const draftOf = (key: string) => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};
export function keepDraft(key: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(key, text.slice(0, MOST_TYPED));
    else localStorage.removeItem(key);
  } catch {
    /* full: not kept */
  }
}

/** A picture as JPEG, at most 1568 px on its longer side: what vision models take, and small enough to keep. */
export async function shrink(file: File): Promise<Picture> {
  const img = await createImageBitmap(file),
    scale = Math.min(1, 1568 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { type: "image/jpeg", data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] };
}
