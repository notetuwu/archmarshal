// The folder a code chat works in, as the page sees it (server/code/workspace/): places, folders, files, git and
// previews. Part of code.ts.

// ---- The folder (server/code/workspace/) ----

/** GET /api/code/places: where a folder may be looked for (home, Documents, the drives…). */
export interface Place {
  path: string;
  name: string;
  kind: "home" | "folder" | "drive";
}
/** GET /api/code/folders?path=: the folders in one, for the folder picker. `parent`: "" at the top. */
export interface FolderList {
  path: string;
  parent: string;
  folders: { name: string; path: string; modified?: number }[];
  /** With ?files=1: the files in it too. */ files?: { name: string; path: string; size: number; modified: number }[];
  /** It has a .git: a hint that it's a project. */ git: boolean;
}

/** One entry of a folder's listing. `path` is relative to the root, forward slashes. */
export interface TreeEntry {
  name: string;
  path: string;
  dir: boolean;
  size?: number;
  /** Left out of the project by .gitignore, or one of the heavy folders (node_modules, .git, dist): shown dimmed, and
   *  not opened by itself. */
  ignored?: boolean;
  /** Its state in git, when the folder is a repository: modified, added (new, untracked), deleted. */
  git?: "M" | "A" | "D";
  /** A folder: whether it holds anything (drawn full or empty, as Drive draws its folders). */
  hasKids?: boolean;
}
/** GET /api/code/tree?root=&dir=: one folder's entries (folders first, then files, by name). */
export interface TreeList {
  dir: string;
  entries: TreeEntry[];
}

/** GET /api/code/file?root=&path=. `text` is absent for a file that isn't text (`binary`) or is too big (`tooBig`).
 *  `head`: the file as git last committed it, when it differs (for showing what changed); absent when the same, new,
 *  or not a repository. */
export interface FileText {
  path: string;
  text?: string;
  size: number;
  mtime: number;
  binary?: boolean;
  tooBig?: boolean;
  head?: string;
}
/** PUT /api/code/file {root, path, text, mtime?}: saves; 409 with {error, mtime} when the file changed on disk since
 *  `mtime` (send without mtime to overwrite). Answers {mtime}. */
/** POST /api/code/new {root, path, dir?}, /api/code/rename {root, from, to}, /api/code/delete {root, path}. */
/** POST /api/code/explorer {root, path}: the file or folder is shown in the operating system's file manager (its
 *  folder is opened, the file selected; a folder is opened itself). */

/** GET /api/code/git?root=: the repository's state. */
export interface GitState {
  repo: boolean;
  branch: string;
  changes: { path: string; git: "M" | "A" | "D" }[];
}

/** GET /api/code/watch?root= (server-sent events, one JSON object per `data:` line): what changed in the folder, as it
 *  happens, heavy folders left out. "git": the repository's state changed (ask /api/code/git again). */
export type WatchEvent =
  | { type: "change"; path: string; kind: "add" | "change" | "remove"; dir: boolean }
  | { type: "git" }
  | { type: "ready" };

// ---- Added later: the folder picker's details, and git history ----
// GET /api/code/folders also gives each folder its `modified` (ms), and with ?files=1 the files in it too (`files`:
// name, path, size, modified), so the picker can list them greyed like the trip planner's.
// POST /api/code/mkdir {path, name}: a new folder anywhere (the picker's "New folder"); answers {path}. 409 if it exists.

/** One commit, for the timeline. `files`: how many it changed (when asked for the whole folder). */
export interface GitCommit {
  id: string;
  short: string;
  subject: string;
  author: string;
  at: number;
  files?: number;
}
/** GET /api/code/log?root=&path=&skip=&limit=: the commits that touched a file (or, without `path`, the repository's),
 *  newest first; `more` when there are older ones. */
export interface GitLog {
  repo: boolean;
  commits: GitCommit[];
  more?: boolean;
}
/** GET /api/code/show?root=&path=&rev=: the file as it was at a commit (`text`), and just before it (`before`, absent
 *  when the commit added it); for the timeline's diff. */
export interface GitShow {
  path: string;
  rev: string;
  text?: string;
  before?: string;
  binary?: boolean;
}
/** GET /api/code/commit?root=&rev=: what a commit changed: its message in full and the files with their state. */
export interface GitCommitInfo extends GitCommit {
  body: string;
  changes: { path: string; git: "M" | "A" | "D" }[];
}

// ---- Added later (previews) ----
// GET  /api/code/raw?root=&path=: the file's bytes, as what its ending says it is (pictures, SVG as image/svg+xml, PDF,
//      sound, video; anything else application/octet-stream), for <img>, <video>, <audio>, an <iframe> for a PDF. At
//      most 50 MB (413 beyond); `Range` is answered (206), so a video can be skipped through. Opened as a page of its
//      own it is sandboxed (an SVG's scripts can't reach Archmarshal).
// POST /api/code/site {root} → {base: "/api/code/site/<token>/"}: the folder served as a site, for previewing HTML in an
//      <iframe src={base + "page.html"}>. The token is the same for the same folder, and has to be asked for again
//      after the server restarted (GET answers 404 until then).
// GET  /api/code/site/<token>/<path>: a file of that folder (a folder: its index.html), with relative links working.
//      The page runs scripts but in a sandbox with an origin of its own ("sandbox allow-scripts allow-forms
//      allow-popups"): it can't read Archmarshal's API, storage or cookies.
