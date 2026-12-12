// What a tab of the code view's side bar gets from the code view (CodeSpace.tsx). The tabs are listed in
// CodeSpace.tsx (SIDE_TABS); each is a file of its own here, shown under the tab row when its tab is picked, and kept
// (with what was typed into it) while another is shown.
import type { Editors } from "../cm";

export interface SideProps {
  /** The main folder (absolute), and every folder of the view: the main one (prefix "") and the project's others,
   *  whose files are named with the folder in front ("[name]/src/x.ts"). */
  root: string;
  roots: { path: string; name: string; prefix: string }[];
  /** The file that's open in front (as the view names it), or null. */
  active: string | null;
  /** Opens a file in a tab that stays, with the keyboard in it. `at`: a place to go to (line and columns from 1;
   *  with `endCol` that stretch of the line is selected). */
  open(path: string, at?: { line: number; col?: number; endCol?: number }): void;
  /** The editor, once a file was opened (null before): the open files' text, the problems the language servers found,
   *  the selection (see cm.ts). */
  editors: Editors | null;
  /** Loads the editor while there's none yet (its language servers are what the Problems tab lists). */
  wake?(): void;
  /** A short note for the person (a toast; `ok`: news that something was done, not a warning). */
  say(text: string, ok?: boolean): void;
  /** A number that changes a moment after files of the folder changed on disk (look again then). */
  changeN: number;
  /** Whether this tab is the one shown now (don't work while it isn't). */
  shown: boolean;
  /** A file kept from the model (the project's patterns): show it with a lock, as the tree does. */
  hidden?: (path: string) => boolean;
  /** The count on the tab's icon (null or 0: none). */
  badge(n: number | null): void;
}
