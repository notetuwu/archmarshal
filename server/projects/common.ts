// What the parts of projects share: where they're kept, the error a route answers with, and path helpers.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";
import type { CodeAllow } from "../../shared/code";

export type Reply = (status: number, body: unknown) => void;
export type Mark = "M" | "A" | "D";

export const DIR = path.join(DATA, "projects");
export const TREES = path.join(DATA, "worktrees");
export const VIEWS = path.join(DATA, "project-views");
export const ALLOWS: CodeAllow[] = ["ask", "edits", "all", "plan"];
/** A diff's text is cut here (the list of files is always whole). */
export const MAX_PATCH = 400_000;
/** What git commits as when the person hasn't told git who they are. */
export const NEUTRAL = ["-c", "user.name=Archmarshal", "-c", "user.email=archmarshal@localhost"];

export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public more: object = {},
  ) {
    super(message);
  }
}

export const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
export const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
export const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r !== "" && r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r);
};
export const short = (chatId: string) => chatId.replace(/[^\w]/g, "").slice(0, 8);
