// The files opened last in a project's folder, read from what the code view keeps; and, as the page goes away, what's
// in sight stamped and everything sent (keep.ts).
import { useEffect, useRef, useState, type RefObject } from "react";
import type { ProjectLayout, ProjectSummary } from "../../../shared/projects";
import { codeOf, flushLayout, saveLayout } from "../keep";
import { filesIn } from "./files-in";

/** What the code view keeps for a folder, as the browser holds it (codeOf reads the same keys). */
function rawCode(folder: string) {
  try {
    return ["code-panes:" + folder, "code-side-w", "code-chat-w"].map((k) => localStorage.getItem(k)).join("\n");
  } catch {
    return "";
  }
}

/** `frontFile`, `tellFront`: the file in front in the code view, and what tells where the person is (useFront.ts);
 *  `hiddenNow`, `sightNow`: whether the page is hidden and the chats in sight (useSight.ts). */
export function useRecentFiles({
  project,
  layout,
  frontFile,
  tellFront,
  hiddenNow,
  sightNow,
}: {
  project: ProjectSummary;
  layout: ProjectLayout;
  frontFile: RefObject<string>;
  tellFront: RefObject<() => void>;
  hiddenNow: RefObject<boolean>;
  sightNow: RefObject<string[]>;
}) {
  // The files opened last in the project's folder, read from what the code view keeps (its open files, each pane's one
  // in front): a file that's opened or brought to the front goes first. That, and the code view's widths, go with
  // the layout.
  const [recentFiles, setRecentFiles] = useState(() => layout.files || []);
  const filesNow = useRef(recentFiles),
    lookFiles = useRef<() => void>(() => {});
  useEffect(() => {
    let was: string | null = null,
      before: unknown = undefined,
      first = true;
    const look = () => {
      // (What the code view keeps is compared as the browser holds it, as text: only read when it changed.)
      const raw = rawCode(project.folder);
      if (raw === was) return tellFront.current();
      was = raw;
      const code = codeOf(project.folder);
      frontFile.current = filesIn(code.panes, true)[0] || "";
      tellFront.current();
      const had = new Set(filesIn(before)),
        hadFront = new Set(filesIn(before, true));
      before = code.panes;
      const open = filesIn(code.panes),
        front = filesIn(code.panes, true);
      const list = filesNow.current,
        now = Date.now(),
        known = new Set(list.map((f) => f.path));
      // (The first look only adds what's open and not listed yet: opening the page isn't opening its files.)
      const fresh = first
        ? open.filter((p) => !known.has(p))
        : [...new Set([...front.filter((p) => !hadFront.has(p)), ...open.filter((p) => !had.has(p))])];
      first = false;
      if (!fresh.length) {
        saveLayout(project.id, { code });
        return;
      }
      const next = [...fresh.map((path) => ({ path, at: now })), ...list.filter((f) => !fresh.includes(f.path))].slice(
        0,
        20,
      );
      filesNow.current = next;
      setRecentFiles(next);
      saveLayout(project.id, { code, files: next });
    };
    lookFiles.current = look;
    look();
    const t = window.setInterval(() => {
      if (!document.hidden) look();
    }, 2500);
    return () => window.clearInterval(t);
  }, [project.id, project.folder]);
  // As the page goes away (a reload, the window closed) or this project's page does (another project opened): what's
  // in sight is stamped, and everything is sent.
  useEffect(() => {
    const away = () => {
      lookFiles.current();
      const now = Date.now();
      saveLayout(project.id, {
        ...(hiddenNow.current ? {} : { left: now }),
        ...(sightNow.current.length ? { opened: Object.fromEntries(sightNow.current.map((id) => [id, now])) } : {}),
      });
      flushLayout(project.id, true);
    };
    window.addEventListener("pagehide", away);
    return () => {
      window.removeEventListener("pagehide", away);
      away();
    };
  }, [project.id]);
  return recentFiles;
}
