// Code mode's folder, from the page's side: asking the server for it (the routes of shared/code.ts), paths, which icon
// a file gets, and what the page remembers in the browser (widths, open tabs, opened folders).
import {
  Database,
  File,
  FileArchive,
  FileCode,
  FileCog,
  FileJson,
  FileLock,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileType,
  Image,
  type LucideIcon,
} from "lucide-react";
import type {
  CodeInfo,
  FileText as FileData,
  FolderList,
  GitCommitInfo,
  GitLog,
  GitShow,
  GitState,
  Place,
  TreeList,
} from "../../shared/code";
import i18n from "i18next";
import { api, post } from "../api";
import { formatNumber } from "../i18n/format";

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
export const getInfo = () => api<CodeInfo>("/api/code");
/** The server answers with the places as a list, or wrapped ({places}). */
export const getPlaces = () =>
  api<Place[] | { places: Place[] }>("/api/code/places").then((r) => (Array.isArray(r) ? r : r.places || []));
export const getFolders = (path: string, files = false) =>
  api<FolderList>(`/api/code/folders?${qs(files ? { path, files: "1" } : { path })}`);
export const getLog = (root: string, path: string, skip = 0) =>
  api<GitLog>(`/api/code/log?${qs({ root, ...(path ? { path } : {}), skip: String(skip), limit: "40" })}`);
export const getShow = (root: string, path: string, rev: string) =>
  api<GitShow>(`/api/code/show?${qs({ root, path, rev })}`);
export const getCommit = (root: string, rev: string) => api<GitCommitInfo>(`/api/code/commit?${qs({ root, rev })}`);
export const getTree = (root: string, dir: string) => api<TreeList>(`/api/code/tree?${qs({ root, dir })}`);
export const getFile = (root: string, path: string) => api<FileData>(`/api/code/file?${qs({ root, path })}`);
export const getGit = (root: string) => api<GitState>(`/api/code/git?${qs({ root })}`);
export const newEntry = (root: string, path: string, dir: boolean) =>
  post<unknown>("/api/code/new", { root, path, dir });
export const renameEntry = (root: string, from: string, to: string) =>
  post<unknown>("/api/code/rename", { root, from, to });
export const deleteEntry = (root: string, path: string) => post<unknown>("/api/code/delete", { root, path });
/** Shows a file or folder in the operating system's file manager (the folder it's in, the file selected). */
export const revealInExplorer = (root: string, path: string) => post<unknown>("/api/code/explorer", { root, path });
/** A file's bytes as they are (a picture for an <img>). `v`: a number that changes when the file does, so it's fetched again. */
export const rawUrl = (root: string, path: string, v?: number) =>
  `/api/code/raw?${qs({ root, path, ...(v ? { v: String(Math.round(v)) } : {}) })}`;
/** Where the folder's files are served as a website (for previewing its pages): an address that ends in "/". It's the
 *  same for the same folder, but has to be asked for again after the server started anew, so it's asked for each load. */
export const getSite = (root: string) =>
  post<{ base: string }>("/api/code/site", { root }).then((r) => (r.base.endsWith("/") ? r.base : `${r.base}/`));
export const isImage = (name: string) => /\.(png|jpe?g|gif|webp|ico|bmp|avif)$/i.test(name);
/** What a file's text can be shown as, beside the text: a picture (SVG), a page (HTML), or reading text (Markdown). */
export const previewOf = (name: string): "svg" | "html" | "md" | null =>
  /\.svg$/i.test(name) ? "svg" : /\.html?$/i.test(name) ? "html" : /\.(md|markdown|mdx)$/i.test(name) ? "md" : null;
export const watchUrl = (root: string) => `/api/code/watch?${qs({ root })}`;

/** Saves a file. `mtime`: only if it's still as it was then; `conflict` says it wasn't (with the time it has now). */
export async function saveFile(
  root: string,
  path: string,
  text: string,
  mtime?: number,
): Promise<{ mtime: number } | { conflict: number }> {
  const res = await fetch("/api/code/file", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ root, path, text, ...(mtime ? { mtime } : {}) }),
  });
  const data = await res.json().catch(() => null);
  if (res.status === 409) return { conflict: Number(data?.mtime) || 0 };
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return { mtime: Number(data?.mtime) || Date.now() };
}

export const baseName = (p: string) =>
  p
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() || p;
/** Folders that are shown under another name than their own: a chat's separate copy of a project is a folder named
 *  by a number, and is called after the project. */
const called = new Map<string, string>();
export const callFolder = (path: string, name: string) => {
  called.set(path.replace(/[\\/]+$/, "").toLowerCase(), name);
};
/** A folder's name as it's shown. */
export const folderName = (p: string) => called.get(p.replace(/[\\/]+$/, "").toLowerCase()) || baseName(p);
export const dirName = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
export const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
/** Every folder above a path, nearest last: "a/b/c.ts" → ["a", "a/b"]. */
export const parentsOf = (p: string) => {
  const parts = p.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
};
const slashes = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
/** A file as the harness names it, relative to the folder; null when it's outside of it. */
export function inFolder(folder: string, file: string): string | null {
  const f = slashes(file),
    root = slashes(folder);
  const absolute = /^([a-z]:)?\//i.test(f);
  if (!absolute) return f.replace(/^\.\//, "");
  const same = /^[a-z]:/i.test(root) ? f.toLowerCase().startsWith(`${root.toLowerCase()}/`) : f.startsWith(`${root}/`);
  return same ? f.slice(root.length + 1) : null;
}
/** A path as the folders down to it, each with its full path: "C:\Users\me" → C:, Users, me. */
export function crumbsOf(p: string): { name: string; path: string }[] {
  const win = /^[a-z]:[\\/]?/i.test(p) || p.startsWith("\\\\"),
    unc = p.startsWith("\\\\"),
    sep = win ? "\\" : "/";
  const out: { name: string; path: string }[] = [];
  let acc = unc ? "\\\\" : win ? "" : "/";
  p.split(/[\\/]+/)
    .filter(Boolean)
    .forEach((part, i) => {
      acc = i === 0 ? (win && !unc ? `${part}\\` : `${acc}${part}`) : `${acc}${acc.endsWith(sep) ? "" : sep}${part}`;
      out.push({ name: part, path: acc });
    });
  return out;
}

/** Whether a file is one of those kept from the model, by a project's patterns (shared/projects.ts, `hide`): each is
 *  a path in any of the project's folders, with "**" for any folders and "*" within a name; a name without a slash
 *  counts in every folder. What's inside a folder that matches is kept too. */
export function hiddenBy(patterns: string[]) {
  const res = patterns
    .map((p) =>
      p
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, ""),
    )
    .filter(Boolean)
    .map((p) => {
      const body = (p.includes("/") ? p : `**/${p}`)
        .split("/")
        .map((seg) =>
          seg === "**"
            ? "\u0000"
            : seg
                .replace(/[.+^${}()|[\]\\]/g, "\\$&")
                .replace(/\*/g, "[^/]*")
                .replace(/\?/g, "[^/]"),
        )
        .join("/")
        .replace(/\u0000\//g, "(?:.*/)?")
        .replace(/\/\u0000/g, "(?:/.*)?")
        .replace(/\u0000/g, ".*");
      return new RegExp(`^${body}(?:/.*)?$`, "i");
    });
  return (path: string) => res.some((r) => r.test(path));
}

export const fmtSize = (n: number) =>
  n < 1024
    ? formatNumber(n, { style: "unit", unit: "byte" })
    : n < 1024 * 1024
      ? formatNumber(n / 1024, { style: "unit", unit: "kilobyte", maximumFractionDigits: n < 10240 ? 1 : 0 })
      : formatNumber(n / 1024 / 1024, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });

/** Whether an error is the server not answering at all (the request didn't get through). */
export const unreachable = (e: unknown) =>
  /failed to fetch|networkerror|load failed/i.test((e as Error)?.message || String(e));
/** An error as it's shown: the server's own message, or that the server can't be reached. */
export const friendly = (e: unknown) =>
  unreachable(e) ? i18n.t("code:files.serverDown") : (e as Error)?.message || String(e);

// Which icon a file gets, and which of the code colours (the --code-* data colours) tints it.
const KINDS: [RegExp, LucideIcon, string][] = [
  [/(^|[-.])lock(\.json|\.yaml|file)?$|\.lock$/i, FileLock, ""],
  [/\.(tsx?|mts|cts)$/i, FileCode, "fn"],
  [/\.(jsx?|mjs|cjs)$/i, FileCode, "num"],
  [/\.(json|jsonc|json5|webmanifest)$/i, FileJson, "num"],
  [/\.(html?|vue|svelte|astro|xml)$/i, FileCode, "kw"],
  [/\.(css|scss|sass|less)$/i, FileCode, "type"],
  [/\.(md|markdown|mdx|txt|rst|log)$|^(readme|license|licence|changelog|notice)$/i, FileText, ""],
  [/\.(py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|lua|dart|zig|ex|exs)$/i, FileCode, "str"],
  [/\.(sh|bash|zsh|fish|ps1|bat|cmd)$|^(makefile|dockerfile)$/i, FileTerminal, "str"],
  [/\.(ya?ml|toml|ini|conf|cfg|env|editorconfig|properties)$|^\.[a-z]+(rc|ignore|attributes)$|^\.env/i, FileCog, ""],
  [/\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i, Image, "kw"],
  [/\.(csv|tsv|xlsx?)$/i, FileSpreadsheet, "str"],
  [/\.(sql|db|sqlite3?)$/i, Database, "type"],
  [/\.(zip|gz|tgz|tar|7z|rar)$/i, FileArchive, ""],
  [/\.(ttf|otf|woff2?)$/i, FileType, ""],
];
export function fileKind(name: string): { Icon: LucideIcon; tint: string } {
  for (const [re, Icon, tint] of KINDS) if (re.test(name)) return { Icon, tint };
  return { Icon: File, tint: "" };
}

/** What the page remembers in the browser. */
export const kept = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : (JSON.parse(v) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage blocked */
    }
  },
};
/** A name's letters in order somewhere in a path, the better the nearer together and the more in the file's own name:
 *  a score, or -1 when they aren't there. */
export function fuzzy(needle: string, path: string): number {
  const n = needle.toLowerCase(),
    p = path.toLowerCase(),
    name = p.slice(p.lastIndexOf("/") + 1);
  if (!n) return 0;
  const at = name.indexOf(n);
  if (at >= 0) return 1000 - at * 2 - name.length;
  const whole = p.indexOf(n);
  if (whole >= 0) return 600 - whole - p.length / 4;
  let i = 0,
    score = 300,
    last = -1;
  for (let k = 0; k < p.length && i < n.length; k++)
    if (p[k] === n[i]) {
      if (last >= 0) score -= Math.min(20, k - last - 1);
      last = k;
      i++;
    }
  return i === n.length ? score - p.length / 4 : -1;
}
