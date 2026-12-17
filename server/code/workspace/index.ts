// The folder a chat in code mode works in: looking for one, its tree, reading and saving its files, watching it
// (shared/code.ts says what goes over the line). Everything here reads and writes files on this computer, so every
// request names a `root` (an absolute path to a folder that exists) and every path in it is checked to stay inside
// that folder, links and junctions included (`at`).
//
//   GET  /api/code/places                  where to look for a folder (home, Desktop, Documents, a code folder, the drives)
//   GET  /api/code/folders?path=           the folders in one, for the folder picker
//   GET  /api/code/tree?root=&dir=         one folder's entries, with what git says of them
//   GET  /api/code/file?root=&path=        a file's text            PUT /api/code/file {root, path, text, mtime?}
//   POST /api/code/new {root, path, dir?}  POST /api/code/rename {root, from, to}  POST /api/code/delete {root, path}
//   POST /api/code/explorer {root, path}  show a file or folder in the operating system's file manager
//   GET  /api/code/git?root=               the branch and what changed
//   GET  /api/code/watch?root=             what changes in the folder, as it happens (server-sent events)
//   POST /api/code/mkdir {path, name}      a new folder anywhere (the picker's "New folder")
//   GET  /api/code/log?root=&path=&skip=&limit=   GET /api/code/show?root=&path=&rev=   GET /api/code/commit?root=&rev=
// ---- The routes --------------------------------------------------------------------------------------------------------
import type http from "node:http";
import { type Reply, Bad, plain } from "./common";
import { rootOf, at } from "./inside";
import { places, folders, mkdir } from "./places";
import { gitSnap } from "./git";
import { log, show, commitInfo } from "./history";
import { tree, readFile, save } from "./tree";
import { create, rename, reveal, remove } from "./files";
import { watchEvents } from "./watch";
import { TYPES } from "./mime";
import { sendFile, site, siteFile } from "./preview";

/** Everything under /api/code/ that is about the folder (places, folders, tree, file, new, rename, delete, git, watch). False: not one of them. */
export async function handleWorkspace(
  method: string,
  p: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const route = `${method} ${p.slice("/api/code/".length)}`;
  try {
    switch (route) {
      case "GET places":
        reply(200, places());
        break;
      case "GET folders":
        reply(200, folders(query.get("path"), query.get("files") === "1"));
        break;
      case "POST mkdir":
        reply(200, mkdir(body));
        break;
      case "GET log":
        reply(200, await log(rootOf(query.get("root")), query));
        break;
      case "GET show":
        reply(200, await show(rootOf(query.get("root")), query));
        break;
      case "GET commit":
        reply(200, await commitInfo(rootOf(query.get("root")), query));
        break;
      case "GET tree":
        reply(200, await tree(rootOf(query.get("root")), query.get("dir") || ""));
        break;
      case "GET file":
        reply(200, await readFile(rootOf(query.get("root")), query.get("path") ?? ""));
        break;
      case "PUT file":
        reply(200, save(rootOf(body?.root), body));
        break;
      case "POST new":
        reply(200, create(rootOf(body?.root), body));
        break;
      case "POST rename":
        reply(200, rename(rootOf(body?.root), body));
        break;
      case "POST delete":
        reply(200, await remove(rootOf(body?.root), body));
        break;
      case "POST explorer":
        reply(200, await reveal(rootOf(body?.root), body));
        break;
      case "GET git":
        reply(200, (await gitSnap(rootOf(query.get("root")))).state);
        break;
      case "GET watch":
        watchEvents(rootOf(query.get("root")), req, res);
        break;
      case "GET raw":
      case "HEAD raw": {
        const root = rootOf(query.get("root"));
        sendFile(req, res, at(root, query.get("path") ?? "").full, TYPES, "sandbox");
        break;
      }
      case "POST site":
        reply(200, site(rootOf(body?.root)));
        break;
      default:
        if ((method !== "GET" && method !== "HEAD") || !route.slice(method.length + 1).startsWith("site/"))
          return false;
        siteFile(route.slice(method.length + 6), req, res);
    }
  } catch (e) {
    if (res.headersSent) {
      res.end();
      return true;
    }
    if (e instanceof Bad) reply(e.status, { error: e.message, ...e.more });
    else {
      const w = plain(e);
      reply(w.status, { error: w.error });
    }
  }
  return true;
}
export { places } from "./places";
export { usedFolder, recentFolders } from "./recent";
