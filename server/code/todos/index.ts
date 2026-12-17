// The To-dos tab of the code view's side bar (src/code/side/TodoPanel/), from the server's side: it reads through a
// folder for the lines that may hold a to-do (a TODO, FIXME, BUG, HACK, NOTE or XXX, or a "[ ]" / "[x]" box) and
// ticks a box in a file that isn't open in the editor. What a line really is (which kind, whether it's in a comment)
// is decided by the page (src/code/side/todo-scan.ts), which reads the open files' text the same way; here only the
// lines that could be one are picked out, so a big folder is a short answer.
//
//   POST /api/code/x/todos        {root, open?: string[]}             → {files: [{path, lines: [[line, text], …]}], known, scanned, more}
//   POST /api/code/x/todos/tick   {root, path, line, col, done, expect?}  → {ok, mtime}
//
// Left out: what git ignores (git itself is asked for the files; without git the folder is walked), the folders that
// hold what was fetched or built, links (never followed, so nothing outside the folder is read), files that aren't
// text, and files over 1 MB. A file is read again only when its size or time changed.
//
// The parts: common.ts (limits, what's left out), paths.ts (staying in the folder), files.ts (which files),
// scan.ts (reading them), tick.ts (ticking a box).
import type { Reply } from "./common";
import { found } from "./scan";
import { tick } from "./tick";

export { rootOf } from "./paths";
export { listFiles } from "./files";

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "POST") return false;
  if (rest === "" || rest === "/") {
    reply(200, await found(body));
    return true;
  }
  if (rest === "/tick") {
    reply(200, tick(body));
    return true;
  }
  return false;
}
