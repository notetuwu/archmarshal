// Finding a server's program: in its kit's folder, in the folder's own node_modules, or on the PATH; and the Node that
// runs a downloaded server's script.
import fs from "node:fs";
import path from "node:path";
import { LSP_DIR, WIN, type Server } from "./servers";

export const kitDir = (kit: string) => path.join(LSP_DIR, kit);
/** A program on the PATH (on Windows also its .exe or .cmd). */
export function onPath(name: string, exts = WIN ? [".exe", ".cmd"] : [""]): string | null {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}
/** What runs a downloaded server's script: this Node when the server runs on a plain Node (while developing), else a
 *  Node on the PATH, else the installed program itself, which acts as Node when told to (packaging/start.cjs). */
export function node(): { cmd: string; env: Record<string, string> } {
  if (/^node(\.exe)?$/i.test(path.basename(process.execPath))) return { cmd: process.execPath, env: {} };
  const own = onPath("node", WIN ? [".exe"] : [""]);
  return own ? { cmd: own, env: {} } : { cmd: process.execPath, env: { ARCHMARSHAL_AS_NODE: "1" } };
}
export const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
/** The folder's own copy of a server (its own TypeScript 7), when it has one. */
export const ownIn = (s: Server, root?: string) => (s.exe && root && isFile(s.exe(root)) ? s.exe(root) : null);
export const ready = (s: Server, root?: string) =>
  s.kit
    ? !!ownIn(s, root) || isFile(s.exe ? s.exe(kitDir(s.kit)) : path.join(kitDir(s.kit), s.main!))
    : !!onPath(s.cmd!);
