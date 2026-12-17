// The code editor's snippets, as far as the server has to do with them: the person's own, kept in the data folder
// as one file in VS Code's format (a name → what's typed, what's put in, what it is, and which languages it's for);
// a folder's own, read from its .vscode/*.code-snippets; which of the built-in ones (src/code/ext/snippets-builtin.ts)
// are switched off; and snippet packs from Open VSX (open-vsx.org, the open registry of VS Code extensions).
// A pack is an extension's .vsix file (a zip), read here with zlib and the zip's own table of contents: only the
// snippet files its package.json names under "contributes.snippets" are kept (in the data folder, one JSON file per
// pack), with their languages. Nothing else of the extension is kept, and nothing of it is run. The only address
// asked is Open VSX's (its downloads come from its own storage, openvsx.eclipsecontent.org).
//   GET    /api/code/x/snippets                       the person's own
//   PUT    /api/code/x/snippets                       {snippets} → written whole
//   GET    /api/code/x/snippets/folder?root=          the folder's .vscode/*.code-snippets, each file as it reads
//   GET    /api/code/x/snippets/extra                 {off: {sets, ones}, packs, snippets: {packId: [{languages, snippets}]}}
//   PUT    /api/code/x/snippets/off {sets, ones}      the built-in sets and single ones ("js:function") that are off → as GET extra
//   GET    /api/code/x/snippets/registry?q=&offset=   Open VSX's extensions in its Snippets category that match
//   GET    /api/code/x/snippets/registry/look?id=     what's in one (downloaded and read, not kept): its languages and snippets
//   POST   /api/code/x/snippets/packs {id}            installs it → as GET extra
//   PUT    /api/code/x/snippets/packs {id, on}        switches it on or off → as GET extra
//   DELETE /api/code/x/snippets/packs?id=             removes it → as GET extra
//
// The parts: common.ts (shapes, limits, checks), jsonc.ts, own.ts (the person's and a folder's), state.ts (what's off,
// the packs installed), registry.ts (Open VSX), zip.ts, look.ts (reading a pack) and packs.ts (installing one).
import { Bad, clean, FILE, writeJson, type Reply } from "./common";
import { readFolder, readOwn } from "./own";
import { lookAt } from "./look";
import { install, remove, switchPack } from "./packs";
import { search } from "./registry";
import { extra, setOff } from "./state";

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "GET") reply(200, { snippets: readOwn() });
    else if (rest === "" && method === "PUT") {
      const list = clean(body?.snippets, true);
      writeJson(FILE, list);
      reply(200, { snippets: list });
    } else if (rest === "/folder" && method === "GET") reply(200, readFolder(query.get("root")));
    else if (rest === "/extra" && method === "GET") reply(200, extra());
    else if (rest === "/off" && method === "PUT") reply(200, setOff(body));
    else if (rest === "/registry" && method === "GET")
      reply(200, await search(query.get("q") || "", Number(query.get("offset")) || 0));
    else if (rest === "/registry/look" && method === "GET") reply(200, (await lookAt(query.get("id") || "")).look);
    else if (rest === "/packs" && method === "POST")
      reply(200, await install(typeof body?.id === "string" ? body.id : ""));
    else if (rest === "/packs" && method === "PUT") reply(200, switchPack(body));
    else if (rest === "/packs" && method === "DELETE") reply(200, remove(query.get("id")));
    else return false;
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
  }
  return true;
}
