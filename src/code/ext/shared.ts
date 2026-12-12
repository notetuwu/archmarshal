// What the editor's parts (the files beside this one) share with the editor itself (../cm.ts).
import { Facet } from "@codemirror/state";

/** Which file a state is of, as the code view names it ("src/app.ts"; "" for none). */
export const fileOf = Facet.define<string, string>({ combine: (v) => v[0] || "" });

/** What the code view gives the editor's parts. */
export interface EditorHost {
  /** The folder a file is in (absolute) and its path there; null for what isn't a file on disk (a commit's file). */
  locate(path: string): { root: string; rel: string } | null;
  /** A short note for the person (a toast; `ok`: news that something was done, not a warning). */
  say(text: string, ok?: boolean): void;
  /** Opens a file in a tab and goes to a place in it (lines and columns from 1). */
  open(path: string, at?: { line: number; col?: number; endCol?: number }): void;
  /** Whether a file is kept from the model (the project's patterns): nothing of it may be sent to one. */
  hidden(path: string): boolean;
}
export const hostOf = Facet.define<EditorHost, EditorHost | null>({ combine: (v) => v[0] || null });
