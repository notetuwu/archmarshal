// What the chat and the artifacts share: the sizes that make a block an artifact, a project's files and edits, what
// the panel is asked to show, and the context the chat gives the code blocks of an answer.
import { createContext } from "react";

/** A code block with more lines than this is an artifact. */
export const ARTIFACT_LINES = 30;
/** A window wider than this has room for the panel beside the conversation, so the panel opens by itself when an
 *  artifact starts to be written. (The stylesheet turns the panel into a drawer up to the same width.) */
export const ARTIFACT_WIDE = 1250;

/** A file of the chat's project: the latest code block with this name, with the edits made to it since. */
export interface ProjectFile {
  /** The name as files are compared: lower case, with "/" between folders and nothing before the first. */
  id: string;
  /** The name as the model wrote it. */
  name: string;
  lang: string;
  text: string;
  /** Still being written. */
  writing: boolean;
}
/** What an "edit" block did to its file. */
export interface EditDone {
  /** The text part the block is in ("<message>.<part>") and the block's own text: how the block finds this. */
  part: string;
  text: string;
  /** The file, by id. */
  id: string;
  /** How many changes the block has so far (whole ones), how many of them didn't fit the file, and the lines the
   *  others left changed (first line from 0, how many). */
  total: number;
  failed: number;
  marks: [number, number][];
  writing: boolean;
}
export interface Project {
  /** In the order they're offered: index.html, the other pages, then the rest by name. */
  files: ProjectFile[];
  edits: EditDone[];
  /** For each message of the chat: how many files the answer writes. */
  named: number[];
}
/** What opens a project file in the panel, as `shown` and `open` take it. */
export const fileKey = (id: string) => `file:${id}`;
/** How the panel is to show what is opened: an edit that is being written (the chat shows the page it changes), or
 *  the lines an edit changed. */
export interface OpenHow {
  edit?: boolean;
  marks?: [number, number][];
}
/** What the chat asks of the panel besides the file: the preview or the code, lines to point out. `n` tells one
 *  asking from the next. */
export interface PanelShow {
  preview?: boolean;
  marks?: [number, number][];
  n: number;
}

/** What the chat gives the code blocks of one text part of an answer. Without it (the small chat beside something),
 *  every block stays in the text. */
export interface ArtifactHost extends Project {
  /** Names the part within the chat ("<message>.<part>"); with a block's place in the part's text it names an
   *  artifact that has no file name. */
  part: string;
  /** The Markdown the part is drawn from, and whether it is still being written. */
  source: string;
  live: boolean;
  /** The artifact shown in the panel, and the panel's element (there once the panel is open). */
  shown: string | null;
  panel: HTMLElement | null;
  /** `byItself`: asked for by an artifact that started to be written, not by the person. */
  open: (key: string, byItself?: boolean, how?: OpenHow) => void;
  close: () => void;
}
export const Artifacts = createContext<ArtifactHost | null>(null);
