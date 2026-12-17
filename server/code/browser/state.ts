// What every part of the chat's browser shares: its sizes and limits, a browser's state, and the browsers running.
import type { ChildProcess } from "node:child_process";
import path from "node:path";
import { DATA } from "../../store";

export const HOME = path.join(DATA, "code", "browser");
export const IDLE = 3 * 60_000,
  WIDTH = 1280,
  HEIGHT = 800;
/** A picture's longest side and a whole page's height, at most (so a small local model can take it); and the size
 *  from which it's sent as a JPEG. */
export const LONGEST = 1568,
  TALLEST = 4000,
  HEAVY = 1_500_000;

/** Something the model is told as it is (the page isn't there, the address isn't allowed): not a fault of ours. */
export class BrowserSays extends Error {}

export interface Browser {
  /** `pid`: the browser's own process, which isn't always the one started (Edge can start itself anew and end the
   *  first, see start). */
  chatId: string;
  child: ChildProcess;
  pid: number;
  dir: string;
  ws: WebSocket;
  next: number;
  asks: Map<number, { done: (r: any) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>;
  /** Since the page opened: what its console said was wrong, and the requests that failed. */
  errors: string[];
  failed: string[];
  /** Requests under way (by id, with their address), and when the network last did anything. */
  loading: Map<string, string>;
  lastNet: number;
  /** The page's own request and what the server answered it (0: nothing yet, or a file). */
  doc: string;
  status: number;
  url: string;
  frame: string;
  onLoad: (() => void) | null;
  /** Messages the page put up (alert, confirm), which are answered for it. */
  dialogs: string[];
  width: number;
  height: number;
  idle?: NodeJS.Timeout;
  gone: boolean;
  /** One call at a time. */
  line: Promise<unknown>;
}
export const browsers = new Map<string, Browser>(),
  starting = new Map<string, Promise<Browser>>();
/** The pages each chat opened lately, newest first. */
export const opened = new Map<string, string[]>();

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const short = (s: string, n = 300) => {
  const one = String(s).replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
