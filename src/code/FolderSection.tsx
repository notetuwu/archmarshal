// One more folder of a project in code mode's side bar (a project can have several, like an editor's workspace):
// a part of its own that folds, with the folder's name as its head, its own tree, its own marks from git, and its
// own "Source control" and "Timeline". It listens to its folder's changes itself. Its files are named, everywhere
// outside of it, with the folder in front: "[name]/src/app.ts" (`prefix`), so they can't be mistaken for the main
// folder's.
import { type Events, sharedEvents } from "../sharedEvents";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import type { GitCommit, GitState, WatchEvent } from "../../shared/code";
import { FileTree, useFileIndex, useTree, type GitMark } from "./FileTree";
import { getGit, kept, parentsOf, watchUrl } from "./files";
import { GitPanels } from "./GitPanels";

export interface ExtraRoot {
  path: string;
  name: string;
  prefix: string;
}
interface Props {
  at: ExtraRoot;
  /** The file open in the editor and the one being worked on, when they are this folder's (named with the prefix). */
  active: string | null;
  live?: { path: string; label: string } | null;
  /** Whether a file of this folder (by its path in it) is kept from the model. */
  locked?: (path: string) => boolean;
  /** Find-a-file is in use: this folder's files are wanted for it. */
  indexed: boolean;
  onFiles: (prefix: string, files: string[]) => void;
  onOpen: (path: string, o: { pin: boolean; diff?: boolean }) => void;
  /** A file of this folder changed on disk, or git's state did (every open file of it may have changed). */
  onDisk: (path: string, kind: "add" | "change" | "remove", dir: boolean) => void;
  onAll: (prefix: string) => void;
  /** This folder's marks from git, for the tabs. */
  onGit: (prefix: string, marks: Map<string, GitMark>) => void;
  onRenamed: (from: string, to: string) => void;
  onDeleted: (path: string) => void;
  onError: (message: string) => void;
  onChange: (path: string, mark: GitMark) => void;
  onCommitFile: (file: string, commit: GitCommit) => void;
}

export function ExtraFolder({
  at,
  active,
  live,
  locked,
  indexed,
  onFiles,
  onOpen,
  onDisk,
  onAll,
  onGit,
  onRenamed,
  onDeleted,
  onError,
  onChange,
  onCommitFile,
}: Props) {
  const { t } = useTranslation("code");
  const { path: root, prefix } = at;
  const [open, setOpen] = useState(() => kept.get(`code-root-open:${root}`, true));
  const tree = useTree(root);
  const [git, setGit] = useState<GitState | null>(null);
  const [gitN, setGitN] = useState(0);
  const [indexN, setIndexN] = useState(0);
  const index = useFileIndex(root, indexed, indexN);
  const tell = useRef({ onFiles, onDisk, onAll, onGit, tree });
  tell.current = { onFiles, onDisk, onAll, onGit, tree };
  useEffect(() => {
    tell.current.onFiles(prefix, index.files);
    return () => tell.current.onFiles(prefix, []);
  }, [prefix, index.files]);
  const refreshGit = useCallback(() => {
    getGit(root)
      .then((g) => {
        setGit(g);
        setGitN((n) => n + 1);
      })
      .catch(() => {
        /* no marks then */
      });
  }, [root]);
  // What changes in the folder reaches the tree, the marks and the open files, as it happens.
  useEffect(() => {
    refreshGit();
    let es: Events,
      was = false,
      again = 0,
      bump = 0,
      over = false,
      tries = 0;
    const listen = () => {
      es = sharedEvents(watchUrl(root));
      es.onmessage = (m) => {
        let ev: WatchEvent;
        try {
          ev = JSON.parse(m.data);
        } catch {
          return;
        }
        if (ev.type === "ready") {
          tries = 0;
          if (was) {
            tell.current.tree.refresh();
            refreshGit();
            tell.current.onAll(prefix);
          }
          was = true;
        } else if (ev.type === "git") {
          refreshGit();
          tell.current.onAll(prefix);
        } else if (ev.type === "change") {
          tell.current.tree.changed(ev.path, ev.kind, ev.dir);
          if (ev.kind !== "change") {
            clearTimeout(bump);
            bump = window.setTimeout(() => setIndexN((n) => n + 1), 600);
          }
          tell.current.onDisk(prefix + ev.path, ev.kind, ev.dir);
        }
      };
      es.onerror = () => {
        es.close();
        clearTimeout(again);
        if (!over) again = window.setTimeout(listen, Math.min(10000, 1000 * ++tries));
      };
    };
    listen();
    return () => {
      over = true;
      es.close();
      clearTimeout(again);
      clearTimeout(bump);
    };
  }, [root, prefix, refreshGit]);
  const gitMap = useMemo(
    () => new Map<string, GitMark>((git?.repo ? git.changes : []).map((c) => [c.path.replace(/\/+$/, ""), c.git])),
    [git],
  );
  const gitDirs = useMemo(() => {
    const m = new Map<string, GitMark>();
    for (const [p, g] of gitMap)
      for (const u of parentsOf(p)) if (m.get(u) !== "M") m.set(u, g === "A" && !m.has(u) ? "A" : "M");
    return m;
  }, [gitMap]);
  useEffect(() => {
    tell.current.onGit(prefix, gitMap);
    return () => tell.current.onGit(prefix, new Map());
  }, [prefix, gitMap]);
  const own = (p: string | null | undefined) => (p && p.startsWith(prefix) ? p.slice(prefix.length) : null);
  const mine = own(active),
    liveHere = live && own(live.path) != null ? { path: own(live.path)!, label: live.label } : null;
  const changes = git?.repo ? git.changes.length : 0;
  return (
    <section className={`cs-root${open ? " open" : ""}`} aria-label={t("codeSpace.root.aria", { name: at.name })}>
      <button
        type="button"
        className="cs-root-head"
        aria-expanded={open}
        title={root}
        onClick={() => {
          setOpen(!open);
          kept.set(`code-root-open:${root}`, !open);
        }}
      >
        <ChevronRight className={`cs-chev${open ? " open" : ""}`} />
        <span>{at.name}</span>
        {changes > 0 && <b title={t("codeSpace.changedFiles", { count: changes })}>{changes}</b>}
      </button>
      {open && (
        <>
          <FileTree
            root={root}
            tree={tree}
            active={mine}
            live={liveHere}
            git={gitMap}
            gitDirs={gitDirs}
            locked={locked}
            onError={onError}
            onRenamed={(from, to) => onRenamed(prefix + from, prefix + to)}
            onDeleted={(p) => onDeleted(prefix + p)}
            onOpen={(p, o) => onOpen(prefix + p, o)}
          />
          <GitPanels
            root={root}
            git={git}
            gitN={gitN}
            file={mine}
            onChange={(p, mark) => onChange(prefix + p, mark)}
            onCommitFile={(file, c) => onCommitFile(prefix + file, c)}
          />
        </>
      )}
    </section>
  );
}
