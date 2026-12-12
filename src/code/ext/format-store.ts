// What the page asks the server about Prettier (server/code/format.ts), without the editor: Settings uses it too, so
// nothing of CodeMirror is here. The editor's side of formatting is ./format.ts.
import { api, post } from "../../api";

/** Which Prettier there is (as server/code/format.ts says it). */
export interface FormatInfo {
  /** npm can be run (the download can be installed). */
  npm: boolean;
  download: { ready: boolean; version?: string; installing?: boolean; error?: string; size: number };
  /** The folder's own, when asked with one: its version, or null for none. */
  own?: string | null;
  /** The folders formatted in lately, and their own Prettier's version (null: none, so the download is used). */
  folders: { root: string; own: string | null }[];
}
/** What formatting a text gave: the new text, or why Prettier didn't (none there, a kind of file it doesn't know, a
 *  file in .prettierignore, a text too big), or a syntax error it found. `by`: whose Prettier it was. */
export type PrettierAnswer =
  | { text: string; by: "own" | "download"; version: string }
  | { skip: "none" | "unknown" | "ignored" | "big"; by?: "own" | "download"; version?: string }
  | { error: string; line?: number; col?: number; by?: "own" | "download"; version?: string };

export const formatInfo = (root?: string) => api<FormatInfo>(`/api/code/x/format${root ? `?${new URLSearchParams({ root })}` : ""}`);
export const installPrettier = () => post<FormatInfo>("/api/code/x/format/install", {});
export const removePrettier = () => api<FormatInfo>("/api/code/x/format", { method: "DELETE" });

/** Asks Prettier to format a file's text (`range`: only that stretch, as offsets in it). */
export async function prettier(root: string, path: string, text: string, range?: [number, number]): Promise<PrettierAnswer> {
  const res = await fetch("/api/code/x/format", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root, path, text, ...(range ? { range } : {}) }) });
  const data = await res.json().catch(() => null);
  // (A syntax error is an answer of its own, 422, with where it is.)
  if (res.status === 422 && data?.error) return data;
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}
/** "Prettier 3.3.3 (the folder's own)", for notes and tooltips. */
export const prettierName = (a: { by?: string; version?: string }) => `Prettier${a.version ? ` ${a.version}` : ""}${a.by === "own" ? " (the folder's own)" : a.by === "download" ? " (downloaded)" : ""}`;

/** Who formatted each file last, and when (the status bar's "Saved" says it in its tooltip). */
const lastBy = new Map<string, string>();
export const noteFormatted = (path: string, by: string) => { lastBy.set(path, `Formatted by ${by} at ${new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}.`); };
export const formattedBy = (path: string) => lastBy.get(path) || "";
