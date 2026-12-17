// The chat's artifacts: the big code blocks and named files of its answers, and the panel beside the conversation
// that shows one (opened by a click, or by itself when one starts to be written in a wide window).
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ARTIFACT_WIDE,
  fileKey,
  isPage,
  projectOf,
  sameProject,
  type OpenHow,
  type PanelShow,
  type Project,
} from "../artifacts";
import type { Props, Shown } from "./types";

export function useArtifacts(side: Props["side"], messages: Shown[]) {
  /** The artifact (a big code block of an answer) open in the panel beside the conversation, and the panel's element.
   *  The small chat has no room for one: there, code stays in the text. */
  const [art, setArt] = useState<string | null>(null);
  const [artPanel, setArtPanel] = useState<HTMLElement | null>(null);
  /** For the answer being written: the artifacts the panel opened on by itself, and whether the person closed it. */
  const artAuto = useRef({ opened: new Set<string>(), closed: false });
  /** What the panel is asked to show of the file besides the file itself (the preview, the lines an edit changed),
   *  and the page last looked at in the preview. */
  const [artShow, setArtShow] = useState<PanelShow | null>(null);
  const shows = useRef(0),
    lastPage = useRef("");
  /** Code is on (code/StepsMode.tsx): the files are beside the chat already, so no artifact opens by itself. */
  const coding = useRef(false);
  const sawPage = useCallback((fileId: string) => {
    lastPage.current = fileId;
  }, []);
  /** By itself (an artifact started to be written): once each in an answer, only in a wide window, and not after the
   *  person closed the panel during this answer. An edit that starts opens the page it changes, in the preview: the
   *  edited file if it is a page, else the page last looked at. A click on an edit shows the lines it changed. */
  const openArt = useCallback((key: string, byItself?: boolean, how?: OpenHow) => {
    const auto = artAuto.current;
    let to = key,
      show: PanelShow | null = null;
    if (byItself) {
      if (coding.current || auto.closed || auto.opened.has(key) || window.innerWidth <= ARTIFACT_WIDE) return;
      auto.opened.add(key);
      if (how?.edit) {
        const files = projectNow.current.files,
          own = files.find((f) => fileKey(f.id) === key);
        const page = own && isPage(own) ? own : files.find((f) => f.id === lastPage.current);
        if (page) {
          to = fileKey(page.id);
          show = { preview: true, n: ++shows.current };
        }
      }
    } else if (how?.marks?.length) show = { preview: false, marks: how.marks, n: ++shows.current };
    setArtShow(show);
    setArt(to);
  }, []);
  const closeArt = useCallback(() => {
    artAuto.current.closed = true;
    setArt(null);
  }, []);
  /** The chat's project: the code blocks the answers gave a file name, by name (the latest block of a name is the
   *  file). The panel goes from file to file, and a page's preview takes its styles, scripts and links from them. */
  const scanned = useRef<Parameters<typeof projectOf>[1]>(new Map());
  // (Kept as it was when the answer's new words changed none of its files: the answers aren't drawn again for them.)
  const kept = useRef<Project | null>(null);
  const project = useMemo(() => {
    const now = projectOf(side ? [] : messages, scanned.current);
    if (!kept.current || !sameProject(kept.current, now)) kept.current = now;
    return kept.current;
  }, [side, messages]);
  const projectNow = useRef(project);
  projectNow.current = project;
  const openFile = useCallback((fileId: string) => setArt(fileKey(fileId)), []);
  const artFile = art ? project.files.find((f) => fileKey(f.id) === art) : undefined;
  const arts = useMemo(
    () => (side ? null : { ...project, shown: art, panel: artPanel, open: openArt, close: closeArt }),
    [side, project, art, artPanel, openArt, closeArt],
  );
  return {
    art,
    setArt,
    artPanel,
    setArtPanel,
    artAuto,
    artShow,
    coding,
    sawPage,
    openArt,
    closeArt,
    project,
    openFile,
    artFile,
    arts,
  };
}
