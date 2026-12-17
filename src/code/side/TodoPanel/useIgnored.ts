// What the To-dos tab leaves out: folders and files ignored from the right-click menu, remembered per main folder
// (in the browser), with which entry leaves a file out.
import { useCallback, useRef, useState } from "react";
import { collator } from "../../../i18n/format";
import { kept } from "../../files";
import type { Ignored } from "./todo-types";

const readIgnored = (key: string): Ignored[] => {
  const v = kept.get<unknown>(key, []);
  return Array.isArray(v)
    ? v.filter((x): x is Ignored => !!x && typeof x.path === "string" && !!x.path && typeof x.dir === "boolean")
    : [];
};

export function useIgnored(root: string) {
  // What's ignored, remembered for the view's main folder.
  const ignoreKey = `code-todo-ignored:${root.replace(/[\\/]+$/, "").toLowerCase()}`;
  const [ignored, setIgnored] = useState<Ignored[]>(() => readIgnored(ignoreKey));
  const ignoredFor = useRef(ignoreKey);
  if (ignoredFor.current !== ignoreKey) {
    ignoredFor.current = ignoreKey;
    setIgnored(readIgnored(ignoreKey));
  }
  const keepIgnored = (list: Ignored[]) => {
    setIgnored(list);
    kept.set(ignoreKey, list);
  };
  /** The ignored entry a file is left out by, if any. */
  const ignoredBy = useCallback(
    (path: string) => ignored.find((x) => (x.dir ? path.startsWith(`${x.path}/`) : path === x.path)),
    [ignored],
  );
  const ignore = (path: string, dir: boolean) => {
    // (What's in a folder that's ignored now goes with it: the folder's entry is enough.)
    keepIgnored(
      [...ignored.filter((x) => x.path !== path && !x.path.startsWith(`${path}/`)), { path, dir }].sort((a, b) =>
        collator().compare(a.path, b.path),
      ),
    );
  };
  return { ignored, keepIgnored, ignoredBy, ignore };
}
