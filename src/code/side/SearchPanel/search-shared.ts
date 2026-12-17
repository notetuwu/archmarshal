// The Search tab's shapes: a file with matches, a search's result, a row of the list; and the request to the server.
import type { Ask, Match } from "../search-core";

/** A file with matches, as the list shows it: `key` is the file as the view names it (what `open` takes). */
export interface Group {
  key: string;
  root: string;
  rel: string;
  matches: Match[];
}
export interface Result {
  groups: Group[];
  count: number;
  more?: "many" | "slow";
  looked: number;
  query: string;
}
export type Row = { g: Group; m?: Match };
/** A row's name in the list: it stays the same when the search is made again. */
export const idOf = (r: Row) => (r.m ? `${r.g.key}\n${r.m.line}:${r.m.col}` : r.g.key);
export type Opts = Pick<Ask, "matchCase" | "wholeWord" | "regex">;

export const newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
export const send = (path: string, body: unknown, signal?: AbortSignal) =>
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
