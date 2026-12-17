// The project's other folders beside the main one: which folder a path is in, and how a step's file is named here.
import { useCallback, useMemo, useRef } from "react";
import { folderName, inFolder } from "../files";
import type { ExtraRoot } from "../FolderSection";
import type { CodeState } from "./state";

export function useFolders({ folder, folders, now }: CodeState) {
  // ---- The project's other folders: a file of one is named with the folder in front ("[name]/src/app.ts") ----
  const extras = useMemo<ExtraRoot[]>(() => {
    const same = (a: string, b: string) =>
        a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase(),
      used = new Set<string>();
    return (folder ? folders || [] : [])
      .filter((f) => f?.path && !same(f.path, folder!))
      .map((f) => {
        const base = f.name || folderName(f.path);
        let name = base,
          n = 2;
        while (used.has(name.toLowerCase())) name = `${base} ${n++}`;
        used.add(name.toLowerCase());
        return { path: f.path, name, prefix: `[${name}]/` };
      });
  }, [folders, folder]);
  const extrasNow = useRef(extras);
  extrasNow.current = extras;
  /** Which folder a file is in, and its path there. */
  const where = useCallback((path: string) => {
    const x = extrasNow.current.find((r) => path.startsWith(r.prefix));
    return x
      ? { root: x.path, rel: path.slice(x.prefix.length), prefix: x.prefix }
      : { root: now.current.folder || "", rel: path, prefix: "" };
  }, []);
  /** A file as a step names it (with the folder it's in, when that's another than the main one), as it's named here;
   *  null when it's in none of the folders. */
  const pathOf = useCallback((file: string, root?: string) => {
    const main = now.current.folder;
    if (!main) return null;
    const same = (a: string, b: string) =>
      a
        .replace(/[\\/]+$/, "")
        .replace(/\\/g, "/")
        .toLowerCase() ===
      b
        .replace(/[\\/]+$/, "")
        .replace(/\\/g, "/")
        .toLowerCase();
    const x = root ? extrasNow.current.find((r) => same(r.path, root)) : undefined;
    if (x) {
      const f = file.replace(/\\/g, "/"),
        named = `${folderName(x.path)}/`;
      return (
        x.prefix +
        (f.startsWith(`${x.name}/`)
          ? f.slice(x.name.length + 1)
          : f.startsWith(named)
            ? f.slice(named.length)
            : (inFolder(x.path, file) ?? f))
      );
    }
    const own = inFolder(main, file);
    if (own != null) return own;
    for (const r of extrasNow.current) {
      const p = inFolder(r.path, file);
      if (p != null) return r.prefix + p;
    }
    return null;
  }, []);
  return { extras, where, pathOf };
}
export type FoldersPart = ReturnType<typeof useFolders>;
