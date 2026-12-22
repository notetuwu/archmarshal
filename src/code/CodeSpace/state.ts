// The state of code mode's place that its parts share: the open files in their groups, git's state, follow, the
// note at the foot, and the refs by which callbacks read what's current without being made again.
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CodeInfo, GitState } from "../../../shared/code";
import type { Editors } from "../cm";
import { kept } from "../files";
import { EMPTY, activeOf, tabsOf, type Doc, type Space } from "../space";
import { label, keysOf } from "../../commands";
import { CursorStore, useSettledCursor } from "../cursorPos";
import type { CodeSpaceProps } from "./common";

export function useCodeState(p: CodeSpaceProps) {
  const { folder, busy, activity } = p;
  const { t } = useTranslation("code");
  /** A tooltip with the command's key, when it has one. */
  const withKey = (tip: string, command: string) => {
    const k = keysOf(command)[0];
    return k ? t("codeSpace.withKey", { tip, key: label(k) }) : tip;
  };
  const rootEl = useRef<HTMLDivElement>(null),
    findEl = useRef<HTMLInputElement>(null);
  const [follow, setFollow] = useState(() => kept.get("code-follow", true));
  /** Follow is on, but the person went elsewhere while the harness works. */
  const [paused, setPaused] = useState(false);
  const [picking, setPicking] = useState(false);
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [note, setNote] = useState<{ text: string; n: number; ok?: boolean } | null>(null);
  // ---- The open files ----
  const [space, setSpace] = useState<Space>(EMPTY);
  const [docs, setDocs] = useState<Record<string, Doc>>({});
  // (Outside React's state: it changes on every key and mouse move of a selection. cursorPos.tsx.)
  const [cursorAt] = useState(() => new CursorStore());
  const cursor = useSettledCursor(cursorAt);
  const [git, setGit] = useState<GitState | null>(null);
  const [gitN, setGitN] = useState(0);
  /** Whether changes on disk reach the page ("off": the server isn't answering; it's asked again by itself). */
  const [link, setLink] = useState<"" | "on" | "off">("");
  const [editors, setEditors] = useState<Editors | null>(null);
  /** The folder whose tabs from last time are back (only then are the tabs kept again). */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const tabs = useMemo(() => tabsOf(space), [space]);
  const active = activeOf(space);
  const activeTab = tabs.find((t) => t.path === active);

  const editorsP = useRef<Promise<Editors> | null>(null),
    ed = useRef<Editors | null>(null);
  /** Each open file's text as it is on disk (what the editor's is compared with when the disk changes). */
  const texts = useRef(new Map<string, string>());
  const want = useRef<{ path: string; line: number; point: boolean } | null>(null),
    wantFocus = useRef(""),
    diffSeen = useRef(new Set<string>());
  const timers = useRef(new Map<string, number>()),
    noteN = useRef(0);
  const now = useRef({ folder, space, tabs, docs, follow, paused, busy, activity, inside: p.inside });
  now.current = { folder, space, tabs, docs, follow, paused, busy, activity, inside: p.inside };
  /** A number that changes a moment after files of the folder changed (a page's preview is loaded again). */
  const [siteN, setSiteN] = useState(0);
  const say = useCallback((text: string, ok?: boolean) => {
    const n = ++noteN.current;
    setNote({ text, n, ok });
    window.setTimeout(() => setNote((x) => (x?.n === n ? null : x)), 7000);
  }, []);
  const patch = useCallback(
    (path: string, p: Partial<Doc>) => setDocs((d) => (d[path] ? { ...d, [path]: { ...d[path], ...p } } : d)),
    [],
  );
  const fn = useRef({
    took: () => {},
    display: (_path: string) => {},
    say: (_text: string, _ok?: boolean) => {},
    typed: (_path: string) => {},
    openAt: (_path: string, _at?: { line: number; col?: number; endCol?: number }) => {},
    jumped: (_path: string, _from: { line: number; col: number }) => {},
  });
  /** A number that changes when what a language server shows in the status bar does. */
  const [lspN, setLspN] = useState(0);
  /** Whether the editor shows: with files open, or as the project's page says. */
  const editing = p.inside ? p.inside.shows !== "chat" : tabs.length > 0;
  return {
    ...p,
    t,
    withKey,
    rootEl,
    findEl,
    follow,
    setFollow,
    paused,
    setPaused,
    picking,
    setPicking,
    info,
    setInfo,
    note,
    setNote,
    space,
    setSpace,
    docs,
    setDocs,
    cursorAt,
    cursor,
    git,
    setGit,
    gitN,
    setGitN,
    link,
    setLink,
    editors,
    setEditors,
    loadedFor,
    setLoadedFor,
    tabs,
    active,
    activeTab,
    editorsP,
    ed,
    texts,
    want,
    wantFocus,
    diffSeen,
    timers,
    now,
    siteN,
    setSiteN,
    say,
    patch,
    fn,
    lspN,
    setLspN,
    editing,
  };
}
export type CodeState = ReturnType<typeof useCodeState>;
