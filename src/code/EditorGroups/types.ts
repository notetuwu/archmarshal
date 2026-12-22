// What the editor groups share: what they need from CodeSpace (EditorCtx), and the kind of data a dragged tab carries.
import type { RefObject } from "react";
import type { Editors } from "../cm";
import { baseName } from "../files";
import { siteName } from "../sites";
import type { Doc, Space, Tab, Target } from "../space";
import type { CursorStore } from "../cursorPos";

/** What the groups need from CodeSpace. */
export interface EditorCtx {
  /** The folder; and a number that changes when files in it did (a page's preview loads again). */
  root: string;
  siteN: number;
  /** Which folder a file is in, and its path there (a project can have several folders; a file of another than the
   *  main one is named with that folder in front, `prefix`). */
  at: (path: string) => { root: string; rel: string; prefix: string };
  /** Shows what a file makes (or stops): a picture or reading text beside its text, a page in a pane of its own. */
  togglePreview: (path: string) => void;
  /** A page's preview went to another page; a picture said how big it is. */
  webAt: (key: string, path: string) => void;
  /** A new browser tab, in the pane the person is in (at an address, or where one can be typed). */
  openSite: (url?: string) => void;
  sized: (path: string, w: number, h: number) => void;
  space: Space;
  docs: Record<string, Doc>;
  editors: Editors | null;
  /** The file the harness is at, and what it's doing there ("editing…"). */
  liveAt: string | null;
  doing: string;
  marks: Map<string, "M" | "A" | "D">;
  originalOf: (path: string) => string | null;
  /** A line to go to once a file is shown, a file whose editor is to get the keyboard, and the files whose changes were jumped to already. */
  want: RefObject<{ path: string; line: number; point: boolean } | null>;
  wantFocus: RefObject<string>;
  diffSeen: RefObject<Set<string>>;
  activate: (path: string) => void;
  close: (path: string) => void;
  pin: (path: string) => void;
  toggleDiff: (path: string) => void;
  focusGroup: (id: string) => void;
  move: (path: string, to: Target) => void;
  closeOthers: (path: string) => void;
  /** A split's boundary after its child `i` is dragged to `at` (0 to 1 along the split), or set back to the middle. */
  resize: (split: string, i: number, at: number) => void;
  evenOut: (split: string, i: number) => void;
  save: (path: string, overwrite?: boolean) => void;
  reload: (path: string) => void;
  keepMine: (path: string) => void;
  drop: (path: string) => void;
  retry: (path: string) => void;
  /** The breadcrumbs: where the cursor is, and opening a file from them (Breadcrumbs.tsx). */
  cursor: CursorStore;
  openAt: (path: string) => void;
}
export const DRAG = "application/x-codespace-tab";
/** Whether what's dragged is one of the tabs. */
export const isTab = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG);
/** The name a tab shows: a browser tab's site, a page's, a commit's file's, or the file's own. */
export const nameOf = (t: Tab) => (t.web?.site ? siteName(t.web.path) : baseName(t.web?.path || t.at?.file || t.path));
