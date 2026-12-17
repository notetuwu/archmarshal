// The places a peek shows, as the language servers give them (PeekPlace) and as it keeps them (by file).

/** A place in a file as the protocol counts (lines and columns from 0). */
export interface PeekPos {
  line: number;
  character: number;
}
/** A place the peek shows. */
export interface PeekPlace {
  /** Its file as the code view names it (its path on disk when it's in none of the view's folders). */
  path: string;
  /** The file's text (null: it couldn't be read). The places of one file share it. */
  text: string | null;
  from: PeekPos;
  to: PeekPos;
  /** Goes there, or to another place of its file (`at`): its file opens in a tab. */
  go(at?: PeekPos): void;
}
/** Fills a peek that's looking: the places, or a sentence when there are none or the looking failed. */
export type PeekFill = (places: PeekPlace[] | string) => void;

export interface Group {
  path: string;
  name: string;
  dir: string;
  text: string | null;
  lines: string[] | null;
  places: Place[];
  open: boolean;
}
export interface Place extends PeekPlace {
  group: Group;
}
export interface Chosen {
  g: Group;
  p: Place | null;
}
