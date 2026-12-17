// What dragging in the file tree needs beyond /api/code/rename (which moves): copying, taking something out of the
// way when it's replaced (kept for a while, so the replace can be undone), and writing files dropped in from the
// computer's file manager. As in workspace.ts, every request names a `root` (an absolute path to a folder that
// exists) and every path is checked to stay inside it, links and junctions included (`at`, the same care as there).
//
//   POST /api/code/x/move/check   {root, dir, names}     which of these names are taken in a folder, with a free name for each
//   POST /api/code/x/move/copy    {root, from, to, fromRoot?}   copies a file or folder (409 when `to` is taken)
//   POST /api/code/x/move/move    {root, from, to, fromRoot}    moves one from another folder into this one (409 when `to` is taken)
// (`fromRoot`: the folder `from` is in, when that's another one than `root`, as between two folders of a project. Each
// end is checked to stay inside its own folder.)
//   POST /api/code/x/move/hold    {root, path}           takes a file or folder out of the folder, kept for a while → {id}
//   POST /api/code/x/move/restore {root, id}             puts it back where it was
//   POST /api/code/x/move/upload  {root, dir, dirs?, files: [{path, data}]}   writes files (base64) into a folder, never over one that's there
//
// The parts: common.ts (limits, plain words for errors), paths.ts (staying in the folder), copy.ts (taken names,
// copying), hold.ts (moving, out of the way and back), upload.ts (files dropped in).
import { plain, type Reply } from "./common";
import { check, copy } from "./copy";
import { hold, move, restore } from "./hold";
import { rootOf } from "./paths";
import { upload } from "./upload";

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "POST") return false;
  try {
    switch (rest) {
      case "/check":
        reply(200, check(rootOf(body?.root), body));
        break;
      case "/copy":
        reply(200, await copy(rootOf(body?.root), body));
        break;
      case "/move":
        reply(200, move(rootOf(body?.root), body));
        break;
      case "/hold":
        reply(200, hold(rootOf(body?.root), body));
        break;
      case "/restore":
        reply(200, restore(rootOf(body?.root), body));
        break;
      case "/upload":
        reply(200, upload(rootOf(body?.root), body));
        break;
      default:
        return false;
    }
  } catch (e) {
    const bad = plain(e);
    reply(bad.status, { error: bad.message, ...bad.more });
  }
  return true;
}
