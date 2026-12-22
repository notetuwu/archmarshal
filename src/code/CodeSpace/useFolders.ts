// The project's other folders beside the main one: which folder a path is in, and how a step's file is named here.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { kept } from "../files";
import { folderName, inFolder } from "../files";
import type { ExtraRoot } from "../FolderSection";
import type { CodeState } from "./state";

/** A folder's own path, or "" when it isn't one (a step's `root` is meant to be). */
const absDir = (p: string) => (/^[a-z]:[\\/]/i.test(p) || p.startsWith("/") ? p.replace(/[\\/]+$/, "") : "");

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
  // Folders of their own, made when a step names a file in none of the folders (a temp one, or another's): its tab is
  // named with the folder in front, like the project's other folders, and kept read only.
  const detachedNow = useRef<ExtraRoot[]>([]);
  // (Kept with the folder, as its tabs are: a tab of a step's file comes back when the folder does.)
  useEffect(() => {
    detachedNow.current = folder ? kept.get<ExtraRoot[]>(`code-detached:${folder}`, []) : [];
  }, [folder]);
  /** Which folder a file is in, and its path there. */
  const where = useCallback((path: string) => {
    const x = [...extrasNow.current, ...detachedNow.current].find((r) => path.startsWith(r.prefix));
    return x
      ? { root: x.path, rel: path.slice(x.prefix.length), prefix: x.prefix }
      : { root: now.current.folder || "", rel: path, prefix: "" };
  }, []);
  /** A file as a step names it (with the folder it's in, when that's another than the main one), as it's named here;
   *  null when it's in none of the folders. `forOpen`: the person asked for it, so a folder of its own is made when
   *  it's in none of them (what follow does is not forOpen: the harness's own plan file stays out of the editor). */
  const pathOf = useCallback((file: string, root?: string, forOpen?: boolean) => {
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
    return forOpen ? openPathOf(file, root) : null;
  }, []);
  /** A file the person asked for in none of the folders: a folder of its own is made for it (named from the folder's
   *  own name, kept from being the same twice), and the file named with the folder in front. */
  const openPathOf = (file: string, root?: string) => {
    // (dirName knows only the forward slash; a step's file on Windows comes with backslashes.)
    const cut = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
    const base = absDir(root || "") || (cut > 0 ? file.slice(0, cut) : "");
    const taken = new Set([...extrasNow.current, ...detachedNow.current].map((r) => r.name.toLowerCase()));
    let name = folderName(base);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${folderName(base)} ${n}`;
    const r: ExtraRoot = { path: base, name, prefix: `[${name}]/` };
    detachedNow.current = [...detachedNow.current, r];
    if (now.current.folder) kept.set(`code-detached:${now.current.folder}`, detachedNow.current);
    const f = file.replace(/\\/g, "/");
    return r.prefix + (inFolder(base, file) ?? f.slice(f.lastIndexOf("/") + 1));
  };
  /** Whether a path is named as it is in this folder: one with a folder in front belongs to that folder's own part
   *  of the tree, not this one's. */
  const inMain = useCallback(
    (p: string | null | undefined) =>
      !!p &&
      !extrasNow.current.some((x) => p.startsWith(x.prefix)) &&
      !detachedNow.current.some((x) => p.startsWith(x.prefix)),
    [],
  );
  return { extras, where, pathOf, inMain };
}
export type FoldersPart = ReturnType<typeof useFolders>;
