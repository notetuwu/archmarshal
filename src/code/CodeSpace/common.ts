// What code mode's place is given by the page that shows it (CodeSpaceProps), and the small constants and helpers
// its parts share: the side bar's and the chat's widths, what follow says the chat is doing, files that aren't text.
import type { ReactNode } from "react";
import type { CodeStep } from "../../../shared/code";
import type { Layout, ProjectShows } from "../../../shared/theme";
import type { Doc } from "../space";

export interface CodeSpaceProps {
  /** The working folder (absolute), or null: none picked yet (the side bar then offers to open one). */
  folder: string | null;
  /** They picked another folder. */
  onFolder: (folder: string) => void;
  /** The chat's folder can't be changed any more (it has messages): the picker is not offered. */
  locked?: boolean;
  /** The name the page's head already shows for this folder (a project's): the side bar doesn't say it again. */
  named?: string;
  /** What the harness is doing to a file right now, for follow mode: a new `n` is a new thing to follow. With follow
   *  on, the file opens and scrolls there; an edit's changed lines light up. */
  activity?: {
    n: number;
    file: string;
    line?: number;
    kind: CodeStep["kind"];
    live: boolean;
    /** The folder the file is in, when it's another than the main one (a step's `root`). */ root?: string;
  } | null;
  /** The person asked for a file (clicked it in a step): opens whatever follow says. `diff`: showing what changed. */
  open?: { n: number; file: string; line?: number; diff?: boolean; root?: string } | null;
  /** The harness is working (the tree and the tabs show it; files it changes reload by themselves). */
  busy?: boolean;
  /** More folders of the project (a project can have several, like an editor's workspace): each is a part of its own
   *  in the side bar, under the main one. And the files kept from the model (patterns, like a .gitignore's): they
   *  have a small lock in the trees. */
  folders?: { path: string; name?: string }[];
  hide?: string[];
  /** A project's office (projects/Office.tsx), a tab of the side bar: what it shows, and the count on its icon. */
  office?: { view: (shown: boolean) => ReactNode; badge: number };
  /** The project's own side bar is on: the side bar here takes the left bar's place. */
  inside?: InsideSpace;
  /** The chat. */
  children: ReactNode;
}

/** What a project's page gives when its side bar stands in the left bar's place (projects/ProjectView/inside-tab.tsx). */
export interface InsideSpace {
  id: string;
  name: string;
  /** The icon and colour the project was given. */
  look: { icon?: string; color?: string };
  folder: string;
  /** The left bar is there instead for now: the side bar here stays away. */
  out: boolean;
  goOut: () => void;
  /** The title of a chat elsewhere that needs the person ("": none). */
  calling: string;
  termOpen: boolean;
  onTerm: () => void;
  onSettings: () => void;
  tabs: Layout["tabs"];
  /** Whether the chat, both or only the code shows. */
  shows: ProjectShows;
  setShows: (s: ProjectShows) => void;
  /** The page's head: over the chat, or over the code when only that shows. */
  head: ReactNode;
  /** The chats' tab, and how many of them wait for the person. */
  chats: ReactNode;
  waiting: number;
}

export const SIDE_W = 250,
  CHAT_W = 420;
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), n));
/** What the chat is doing to a file: the word on its tab, and the tooltip of its row in the tree (keys). */
export const DOING: Partial<Record<CodeStep["kind"], string>> = {
  edit: "codeSpace.doing.edit",
  write: "codeSpace.doing.write",
  read: "codeSpace.doing.read",
  search: "codeSpace.doing.search",
};
export const LIVE: Partial<Record<CodeStep["kind"], string>> = {
  edit: "codeSpace.live.edit",
  write: "codeSpace.live.write",
  read: "codeSpace.live.read",
  search: "codeSpace.live.search",
};
/** Kinds of file that are never text: follow doesn't open them. */
export const NOT_TEXT =
  /\.(png|jpe?g|gif|webp|ico|bmp|avif|pdf|zip|gz|tgz|7z|rar|exe|dll|so|dylib|woff2?|ttf|otf|mp[34]|mov|webm|wav|ogg|bin|db|sqlite3?|lockb|node|wasm)$/i;
export const NEW_DOC: Doc = { state: "loading", mtime: 0, size: 0, lang: "", dirty: false };
/** A file of the folder's own (not a commit's version of one, nor a page's preview). */
export const ownFile = (path: string | null): path is string => !!path && !/^(git|web):/.test(path);
