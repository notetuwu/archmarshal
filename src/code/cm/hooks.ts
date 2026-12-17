// What the code view gives the editor: hooks it calls when something happens to a file, and what it asks of the
// view (where a file is, to open one, to say something).
export interface EditorHooks {
  /** The file now differs from what was saved, or is the same again. */
  onDirty: (path: string, dirty: boolean) => void;
  /** Where the cursor is in a file that's shown (1-based), and how many characters are selected. */
  onCursor: (path: string, line: number, col: number, selected: number) => void;
  /** The person changed the text themselves (not a reload from disk). */
  onType: (path: string) => void;
  /** The text changed, by the person or from the disk. */
  onChange: (path: string) => void;
  /** The person went into a file's editor. */
  onFocus: (path: string) => void;
  /** The folder a file is in and its path there; a file on disk as the view names it (null: not in its folders). */
  locate: (path: string) => { root: string; rel: string } | null;
  nameOf: (abs: string) => string | null;
  /** Opens a file in a tab and brings it to the front (a definition in another file). */
  display: (path: string) => void;
  /** Opens a file in a tab and goes to a place in it. */
  openAt: (path: string, at?: { line: number; col?: number; endCol?: number }) => void;
  /** What a file's language server is doing changed (the status bar). */
  onLsp: () => void;
  /** A short note for the person (`ok`: news that something was done, not a warning). */
  say: (text: string, ok?: boolean) => void;
  /** Whether a file is kept from the model (the project's patterns). */
  hidden: (path: string) => boolean;
  /** The cursor jumped in a file (to a definition, or more than 10 lines): where it was (navHistory.ts). */
  onJump?: (path: string, from: { line: number; col: number }) => void;
}
