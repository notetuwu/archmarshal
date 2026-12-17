// The REST half of the editor's server part: the language servers' list, downloads and removal, and the shortcuts.
import fs from "node:fs";
import path from "node:path";
import { install, list, remove } from "./install";
import { cleanKeys, readKeys, writeKeys } from "./keys";
import { Bad } from "./servers";

/** The REST half: the language servers and the shortcuts. */
export async function handleEditor(
  method: string,
  p: string,
  q: URLSearchParams,
  b: any,
  reply: (status: number, body: unknown) => void,
): Promise<boolean> {
  try {
    if (p === "/api/code/keys" && method === "GET") {
      reply(200, { bindings: readKeys() });
      return true;
    }
    if (p === "/api/code/keys" && method === "PUT") {
      const k = cleanKeys(b?.bindings);
      writeKeys(k);
      reply(200, { bindings: k });
      return true;
    }
    if (p === "/api/code/lsp/real" && method === "GET") {
      const raw = q.get("path") || "";
      let real = "";
      try {
        if (path.isAbsolute(raw) && !raw.includes("\0")) real = fs.realpathSync.native(raw);
      } catch {
        /* not there */
      }
      reply(real ? 200 : 404, real ? { path: real } : { error: "That isn't there." });
      return true;
    }
    if (p === "/api/code/lsp" && method === "GET") {
      const r = q.get("root") || "";
      reply(200, list(r && path.isAbsolute(r) && !r.includes("\0") ? path.resolve(r) : undefined));
      return true;
    }
    const one = p.match(/^\/api\/code\/lsp\/([\w-]+)(\/install)?$/);
    if (one && method === "POST" && one[2]) {
      await install(one[1]);
      reply(200, list());
      return true;
    }
    if (one && method === "DELETE" && !one[2]) {
      remove(one[1]);
      reply(200, list());
      return true;
    }
    return false;
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
    return true;
  }
}
