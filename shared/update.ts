// What the server and Settings → Updates say to each other about versions: the installed one, a newer one on GitHub,
// installing it, and what changed in each (read from the git history when the page is built, scripts/changelog.mjs).

/** One change (a commit): its subject, an introduction, and its points, grouped under small headings. */
export interface Change {
  subject: string;
  intro: string;
  groups: { head: string; points: string[] }[];
}
/** A version and what changed in it. */
export interface Release {
  version: string;
  date: string;
  changes: Change[];
}

/** installer: Windows, installed with the setup; portable: the Windows zip; mac: the .app swapped for the new one; linux:
 *  the folder swapped for the new one; manual: download it yourself (it can't change where it's installed). */
export type UpdateMode = "installer" | "portable" | "mac" | "linux" | "manual";

export interface UpdateInfo {
  current: string;
  latest: string;
  newer: boolean;
  notesUrl: string;
  mode: UpdateMode;
  asset?: { name: string; url: string; size: number; sha256?: string };
  /** When GitHub was last asked successfully (ms). */
  checkedAt: number;
}

export interface UpdateStatus {
  phase: "idle" | "downloading" | "installing" | "error";
  received: number;
  total: number;
  error?: string;
}

/** GET /api/update. */
export interface UpdateState {
  version: string;
  /** Only the installed app updates itself; a copy run from its folder (npm start, the live copy) doesn't. */
  packaged: boolean;
  mode: UpdateMode;
  info: UpdateInfo | null;
  /** Why the last check failed ("" when it didn't). */
  error: string;
  /** The automatic check (hourly) is on. */
  auto: boolean;
  status: UpdateStatus;
  /** GitHub asked to wait: no check before this (ms; 0: none). */
  waitUntil: number;
  /** The first start after an update: the version it came from, until the page has shown what's new (POST
   *  /api/update/seen). */
  updatedFrom?: string;
}

/** Above 0 when `a` is newer than `b`, below when older, 0 when the same. */
export function compareVersions(a: string, b: string) {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
