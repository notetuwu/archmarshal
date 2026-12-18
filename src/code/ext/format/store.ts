// What the page asks the server about Biome, the formatter (server/code/format/), without the editor: Settings uses it too, so
// nothing of CodeMirror is here. The editor's side of formatting is ./index.ts.
import i18n from "i18next";
import { formatTime } from "../../../i18n/format";
import { api, post } from "../../../api";
import { FORMATTER } from "./langs";

/** Which Biome there is (as server/code/format/ says it). */
export interface FormatInfo {
  /** The download can be installed (always now: it needs no npm; the name stays). */
  npm: boolean;
  download: { ready: boolean; version?: string; installing?: boolean; error?: string; size: number };
  /** The folder's own, when asked with one: its version, or null for none. */
  own?: string | null;
  /** The folders formatted in lately, and their own Biome's version (null: none, so the download is used). */
  folders: { root: string; own: string | null }[];
}
/** What formatting a text gave: the new text, or why Biome didn't (none there, a kind of file or a selection it
 *  doesn't do, a file .prettierignore or biome.json leaves out, a text too big), or a syntax error it found. `by`:
 *  whose Biome it was. */
export type PrettierAnswer =
  | { text: string; by: "own" | "download"; version: string }
  | { skip: "none" | "unknown" | "ignored" | "big"; by?: "own" | "download"; version?: string }
  | { error: string; line?: number; col?: number; by?: "own" | "download"; version?: string };

export const formatInfo = (root?: string) =>
  api<FormatInfo>(`/api/code/x/format${root ? `?${new URLSearchParams({ root })}` : ""}`);
export const installPrettier = () => post<FormatInfo>("/api/code/x/format/install", {});
export const removePrettier = () => api<FormatInfo>("/api/code/x/format", { method: "DELETE" });

/** Asks Biome to format a file's text (`range`: only that stretch, as offsets in it). */
export async function prettier(
  root: string,
  path: string,
  text: string,
  range?: [number, number],
): Promise<PrettierAnswer> {
  const res = await fetch("/api/code/x/format", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ root, path, text, ...(range ? { range } : {}) }),
  });
  const data = await res.json().catch(() => null);
  // (A syntax error is an answer of its own, 422, with where it is.)
  if (res.status === 422 && data?.error) return data;
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}
/** "Biome 2.6.11 (from the folder)", for notes and tooltips: in the language shown when it's called. */
export const prettierName = (a: { by?: string; version?: string }) => {
  const name = `${FORMATTER}${a.version ? ` ${a.version}` : ""}`;
  return a.by === "own"
    ? i18n.t("codeTools:format.prettierOwn", { name })
    : a.by === "download"
      ? i18n.t("codeTools:format.prettierDownloaded", { name })
      : name;
};

/** Who formatted each file last, and when (the status bar's "Saved" says it in its tooltip). */
const lastBy = new Map<string, { by: string; at: number }>();
export const noteFormatted = (path: string, by: string) => {
  lastBy.set(path, { by, at: Date.now() });
};
export const formattedBy = (path: string) => {
  const l = lastBy.get(path);
  return l ? i18n.t("codeTools:format.lastBy", { formatter: l.by, time: formatTime(l.at) }) : "";
};
