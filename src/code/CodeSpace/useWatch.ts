// Git's state and what happens on disk: the folder's changes stream in (watchUrl), and the tree, the open files,
// the file index and git's marks keep up. The stream is asked for anew while the server is away.
import { useCallback, useEffect, useRef } from "react";
import { type Events, sharedEvents } from "../../sharedEvents";
import type { WatchEvent } from "../../../shared/code";
import { getGit, watchUrl } from "../files";
import { gitMoved } from "../git-prefs";
import type { WithSave } from "./stages";

export function useWatch({
  now,
  setGit,
  setGitN,
  tree,
  folder,
  timers,
  disk,
  setLink,
  ed,
  setSiteN,
  setIndexN,
  patch,
}: WithSave) {
  // ---- Git, and what happens on disk ----
  const refreshGit = useCallback(() => {
    const root = now.current.folder;
    if (root)
      getGit(root)
        .then((g) => {
          if (now.current.folder === root) {
            setGit(g);
            setGitN((n) => n + 1);
            gitMoved();
          }
        })
        .catch(() => {
          /* no marks then */
        });
  }, []);
  const treeRef = useRef(tree);
  treeRef.current = tree;
  useEffect(() => {
    if (!folder) return;
    refreshGit();
    let es: Events,
      was = false,
      bump = 0,
      again = 0,
      over = false,
      tries = 0,
      site = 0;
    const soon = (path: string) => {
      clearTimeout(timers.current.get(path));
      timers.current.set(
        path,
        window.setTimeout(() => {
          timers.current.delete(path);
          disk(path);
        }, 70),
      );
    };
    // The stream ends when the server starts again (or the folder is gone): it's asked for anew until it's back. (The
    // browser only tries again by itself when the connection broke, not when the server said no.)
    const listen = () => {
      es = sharedEvents(watchUrl(folder));
      es.onmessage = heard;
      es.onerror = () => {
        setLink("off");
        es.close();
        clearTimeout(again);
        if (!over) again = window.setTimeout(listen, Math.min(10000, 1000 * ++tries));
      };
    };
    const heard = (m: { data: string }) => {
      let ev: WatchEvent;
      try {
        ev = JSON.parse(m.data);
      } catch {
        return;
      }
      const open = now.current.tabs.filter((t) => !t.at && !t.web);
      if (ev.type === "ready") {
        setLink("on");
        tries = 0;
        // Back after the server was away: things may have changed meanwhile.
        if (was) {
          treeRef.current.refresh();
          refreshGit();
          for (const t of open) soon(t.path);
        }
        was = true;
      } else if (ev.type === "git") {
        refreshGit();
        for (const t of open) soon(t.path);
      } else if (ev.type === "change") {
        const { path, kind, dir } = ev;
        treeRef.current.changed(path, kind, dir);
        ed.current?.lspTouched(dir ? undefined : [{ path, kind }]);
        if (!dir) {
          clearTimeout(site);
          site = window.setTimeout(() => setSiteN((n) => n + 1), 350);
        }
        if (kind !== "change") {
          clearTimeout(bump);
          bump = window.setTimeout(() => setIndexN((n) => n + 1), 600);
        }
        for (const t of open) {
          if (t.path === path && !dir) {
            if (kind === "remove") {
              clearTimeout(timers.current.get(path));
              patch(path, { gone: true });
            } else soon(path);
          } else if (dir && kind === "remove" && t.path.startsWith(`${path}/`)) patch(t.path, { gone: true });
        }
      }
    };
    listen();
    return () => {
      over = true;
      es.close();
      clearTimeout(again);
      clearTimeout(bump);
      clearTimeout(site);
      for (const t of timers.current.values()) clearTimeout(t);
      timers.current.clear();
    };
  }, [folder, disk, patch, refreshGit]);
}
