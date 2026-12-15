// Drive (server/drive/, src/drive/): what the server and the page agree on.

/** One entry of a folder. `size` is -1 for a folder; `hasKids` says whether a folder holds anything. */
export interface DriveEntry { name: string; dir: boolean; size: number; mtime: number; ctime: number; kind: string; hasKids: boolean }
/** A folder on this computer shown as a drive, with the colour its icon wears (0–5). */
export interface DriveInfo { id: string; name: string; path: string; color: number }
/** A folder kept in the left bar for quick reach: its drive and the path inside it. */
export interface DrivePin { id: string; drive: string; rel: string; name: string }
export interface DriveState { drives: DriveInfo[]; pinned: DrivePin[] }
/** One column the list is sorted by, and which way. Several keys sort one after another. */
export interface DriveSortKey { by: "name" | "date" | "size" | "type"; dir: 1 | -1 }
/** What the list is grouped into. */
export type DriveGroupBy = "none" | "type" | "date";
/** A folder the page is looking at: a drive and the path inside it ("" for the drive's top). */
export interface DrivePlace { drive: string; rel: string }
