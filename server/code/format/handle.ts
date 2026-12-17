// Formatting one file, and the routes.
import path from "node:path";
import { Bad, fileIn, MAX_TEXT, rootOf, type Reply } from "./common";
import { info, install, remove } from "./download";
import { downloaded, ignoreFor, noteRoot, ownFrom, versionOf } from "./which";
import { ask } from "./workers";

// ---- Formatting one file ----
export async function format(b: any): Promise<[number, unknown]> {
  const root = rootOf(b?.root),
    file = fileIn(root, b?.path);
  if (typeof b?.text !== "string") throw new Bad(400, "Say what the text is.");
  if (b.text.length > MAX_TEXT) return [200, { skip: "big" }];
  let range: [number, number] | undefined;
  if (Array.isArray(b.range)) {
    const [a, z] = b.range.map(Number);
    if (!Number.isInteger(a) || !Number.isInteger(z) || a < 0 || z < a || z > b.text.length)
      throw new Bad(400, "That stretch isn't in the text.");
    range = [a, z];
  }
  const own = ownFrom(path.dirname(file)),
    pkg = own || downloaded();
  noteRoot(own ? path.dirname(path.dirname(own)) : root);
  if (!pkg) return [200, { skip: "none" }];
  // (Its plugins and settings are looked for from the folder that has its node_modules, as the command would.)
  const a = await ask(pkg, own ? path.dirname(path.dirname(own)) : root, {
    file,
    text: b.text,
    ignore: ignoreFor(root, file),
    range,
  });
  const by = own ? "own" : "download",
    version = a.version || versionOf(pkg) || "";
  if (a.error) return [422, { error: a.error, line: a.line, col: a.col, by, version }];
  if (a.skip) return [200, { skip: a.skip, by, version }];
  return [200, { text: a.text, by, version }];
}

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "GET") {
      const r = query.get("root") || "";
      reply(200, info(r ? rootOf(r) : undefined));
      return true;
    }
    if (rest === "" && method === "POST") {
      const [status, out] = await format(body);
      reply(status, out);
      return true;
    }
    if (rest === "" && method === "DELETE") {
      remove();
      reply(200, info());
      return true;
    }
    if (rest === "/install" && method === "POST") {
      await install();
      reply(200, info());
      return true;
    }
    return false;
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
    return true;
  }
}
