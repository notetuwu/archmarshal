// What Strata is doing, as the server says it (server/strata.ts, strataStatus) and every view shows it: Settings'
// list of local models and Strata's own page, the model menu, the line above a chat's box, the chat's tools.

/** absent: not installed (and no address elsewhere). off: no model loaded. downloading / starting: a model is being
 *  got or read onto the card (`model` says which). paused: its download is paused. running: `model` is loaded and
 *  answers. stopping: it's being taken out. failed: the last start didn't work (`error`; said for half an hour). */
export type StrataState = "absent" | "off" | "downloading" | "paused" | "starting" | "running" | "stopping" | "failed";

/** A download under way or paused. Bytes, and bytes a second; `left` in seconds (0: not known yet); `limit` the speed
 *  limit it runs under (0: none); `whole`: done and total are the whole model's, else this file's (`nth` of several). */
export interface StrataDownload {
  model: string;
  file: string;
  nth: number;
  done: number;
  total: number;
  rate: number;
  left: number;
  limit: number;
  paused: boolean;
  whole: boolean;
}

export interface StrataStatus {
  state: StrataState;
  model: string;
  installed: boolean;
  /** Started and stopped from here (installed, at an address on this computer). */ managed: boolean;
  /** The model Start starts: the one last run here. */ last: string;
  serving: string[];
  /** It's answering somebody, or one of the chats works with it. */ busy: boolean;
  /** When the running model is stopped for being unused (0: it isn't). */ stopsAt: number;
  /** A game has the graphics card (server/games.ts). */ game?: { name: string };
  /** Strata's own last line while it starts; when the download or start began. */ line: string;
  started: number;
  error: string;
  download: StrataDownload | null;
  /** The download speed limit in Settings, bytes a second (0: none). */ limit: number;
}
