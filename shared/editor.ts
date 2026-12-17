// What the code editor's own server part says (server/code/editor.ts): the language servers that make the editor
// understand code (completion, errors, go to definition), and the keyboard shortcuts the person changed.

/** One language server: where it comes from, and whether it's here. */
export interface LspServerInfo {
  id: string;
  /** "TypeScript and JavaScript" */
  name: string;
  /** The kinds of file it understands, as extensions without the dot. */
  exts: string[];
  /** "download": Archmarshal installs it (with npm, into its data folder); "path": a program of its own the person
   *  installs (rust-analyzer, gopls, clangd), found on the PATH. */
  source: "download" | "path";
  /** It can be started now. */
  ready: boolean;
  /** Being installed. */
  installing?: boolean;
  /** Why the last install failed, or why it can't be found. */
  error?: string;
  /** For one on the PATH: the program's name; for a download: what's installed (with its version once it is). */
  what: string;
  /** How big the download is, roughly, in MB. */
  size?: number;
}

export interface LspList {
  servers: LspServerInfo[];
  /** npm can be run (a download can be installed). */ npm: boolean;
}

/** The shortcuts the person changed: by command, the keys it has now ([] = none). Commands not named keep theirs. */
export type KeyBindings = Record<string, string[]>;
