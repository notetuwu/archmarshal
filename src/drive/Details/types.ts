// What Drive's sidebar (Details.tsx) is given to show.
import type { DriveEntry } from "../../../shared/drive";

/** What the sidebar shows: the one selected thing with its entry, or — for the folder on screen (the menu's
 *  Properties on blank space) — a folder with no entry of its own; its dates are read from its parent's listing. */
export interface DetailsInfo {
  entry: DriveEntry | null;
  rel: string;
  name: string;
}
