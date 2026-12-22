// Drive (server/drive/, src/drive/): what the server and the page agree on.

/** One entry of a folder. `size` is -1 for a folder; `hasKids` says whether a folder holds anything. */
export interface DriveEntry {
  name: string;
  dir: boolean;
  size: number;
  mtime: number;
  ctime: number;
  kind: string;
  hasKids: boolean;
}
/** A folder on this computer shown as a drive, with the colour its icon wears, picked freely (#rrggbb). */
export interface DriveInfo {
  id: string;
  name: string;
  path: string;
  color: string;
  /** On somebody else's computer, shared with this person (`path`: that computer's name). */
  shared?: boolean;
}
/** A folder kept in the left bar for quick reach: its drive and the path inside it. */
export interface DrivePin {
  id: string;
  drive: string;
  rel: string;
  name: string;
}
export interface DriveState {
  drives: DriveInfo[];
  pinned: DrivePin[];
}
/** One column the list is sorted by, and which way. Several keys sort one after another. */
export interface DriveSortKey {
  by: "name" | "date" | "size" | "type";
  dir: 1 | -1;
}
/** What the list is grouped into. */
export type DriveGroupBy = "none" | "type" | "date";
/** A folder the page is looking at: a drive and the path inside it ("" for the drive's top). */
export interface DrivePlace {
  drive: string;
  rel: string;
}

/** One thing that happened to a file or folder (server/drive/activity.ts, data/drive-activity.json): when it happened,
 *  on which drive and at which path (the path the thing had then — a rename or a move is kept at the new one), by whom
 *  ("me", or "guest:<email>" for the person a folder is shared with), what, and a detail in a few words (an address,
 *  an old name, the folder something moved from). */
export interface DriveActivityEvent {
  at: number;
  drive: string;
  rel: string;
  who: string;
  what:
    "upload" | "update" | "delete" | "rename" | "move" | "mkdir" | "share" | "unshare" | "override" | "desc" | "open";
  detail: string;
}

/** What the sidebar's preview card shows of a file (GET /api/drive/preview, server/drive/preview/). Pictures,
 *  videos, PDFs and fonts aren't asked for: the page shows those from the file itself.
 *  - text: the first lines of a text file (any ending, when its bytes look like text); `more` when there are more.
 *  - table: the first rows of a CSV/TSV or of a spreadsheet's first sheet (`sheet`: its name).
 *  - doc: a document's first paragraphs (docx, odt), headings marked.
 *  - slide: a presentation's first slide (pptx, odp): its title and text, and how many slides there are.
 *  - archive: a zip's first entries and how many it holds.
 *  - audio: a song's tags (title, artist, album, a cover picture as a data: URL), when it carries them.
 *  - none: nothing to show but the file's type. */
export type DrivePreview =
  | { kind: "text"; text: string; more: boolean }
  | { kind: "table"; rows: string[][]; more: boolean; sheet?: string }
  | { kind: "doc"; blocks: { text: string; head?: boolean }[]; more: boolean }
  | { kind: "slide"; title: string; blocks: string[]; slides: number }
  | { kind: "archive"; entries: { name: string; dir: boolean; size: number }[]; total: number }
  | { kind: "audio"; title?: string; artist?: string; album?: string; cover?: string }
  | { kind: "none" };
