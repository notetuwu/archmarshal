// Code mode's commands (../../commands: the keys are the person's to change), the file in front for the chats in
// this view (../chatRef), and a click on a line's blame note showing that commit in Source control.
import { useEffect, useMemo, useRef } from "react";
import { askConfirm } from "../../Ask";
import { commandsChanged, useCommands } from "../../commands";
import { baseName, folderName } from "../files";
import { EMPTY, activate, canSplit, focusedOf, groupOf, moveTab } from "../space";
import { crumbsShown, setCrumbsShown } from "../Breadcrumbs";
import { autoSave, setAutoSave } from "../autosave";
import { commitWanted, gitPrefs, onGitPrefs, setGitPrefs } from "../git-prefs";
import { useRefSource } from "../chatRef";
import { giveFiles } from "../../finder/files";
import { fileSource, goToFile as goToFileOf } from "./goToFile";
import type { WithCtx } from "./stages";
import { useShowSide } from "./useShowSide";
import { useSiteLinks } from "./useSiteLinks";

export function useCodeCommands(c: WithCtx) {
  const {
    folder,
    space,
    took,
    setSpace,
    wantFocus,
    setRailed,
    rootEl,
    extras,
    save,
    say,
    t,
    tabs,
    docs,
    closeTab,
    ctx,
    toggleFollow,
    disk,
    ed,
    active,
    railed,
    activeTab,
    editing,
    cursor,
    editors,
    where,
    pathOf,
    isHidden,
    openAt,
  } = c;
  const goToFile = () => goToFileOf(c);
  // (The finder looks through this view's files too, while it's shown. What it's given is read when it opens.)
  const all = useRef(c);
  all.current = c;
  useEffect(
    () =>
      giveFiles({
        el: () => (all.current.folder ? all.current.rootEl.current : null),
        find: (q) => source.current.find(q),
        open: (it) => source.current.open(it),
        looking: (on) => {
          source.current = fileSource(all.current);
          source.current.looking(on);
        },
      }),
    [],
  );
  useSiteLinks(c);
  const source = useRef(fileSource(c));
  /** The tab beside the chosen one in the pane the person is in. */
  const stepTab = (by: number) => {
    const g = focusedOf(space);
    if (!g || g.tabs.length < 2) return;
    const i = g.tabs.findIndex((t) => t.path === g.active),
      next = g.tabs[(i + by + g.tabs.length) % g.tabs.length];
    took();
    setSpace((s) => activate(s, next.path));
    wantFocus.current = next.path;
  };
  const has =
    <T>(f: () => T) =>
    () =>
      folder ? f() : false;
  const { showSide, shownTabs } = useShowSide(c);
  const sideRoots = useMemo(
    () => (folder ? [{ path: folder, name: folderName(folder), prefix: "" }, ...extras] : []),
    [folder, extras],
  );
  const withFile = (f: (path: string) => unknown) => () => {
    if (!folder || !active) return false;
    f(active);
  };
  const fileShown = !!folder && !!active && editing;
  useEffect(commandsChanged, [fileShown]);
  useCommands(rootEl, {
    "code.goToFile": has(goToFile),
    "code.browser": has(() => c.openSite()),
    "code.breadcrumbs": has(() => setCrumbsShown(!crumbsShown())),
    "code.save": withFile((p) => save(p)),
    "code.autoSave": has(() => {
      const on = autoSave().mode !== "off";
      setAutoSave({ mode: on ? "off" : "delay" });
      say(on ? t("codeSpace.autoSave.offToast") : t("codeSpace.autoSave.onToast"), true);
    }),
    "code.saveAll": has(() => {
      for (const t of tabs) if (docs[t.path]?.dirty) save(t.path);
    }),
    // (There only with a file on the page: the top bar's File and Edit menus go by it.)
    "code.close": fileShown ? () => void closeTab(active!) : undefined,
    "code.closeAll": has(
      () =>
        void (async () => {
          const dirty = tabs.filter((t) => docs[t.path]?.dirty);
          if (
            dirty.length &&
            !(await askConfirm({
              ask:
                dirty.length === 1
                  ? t("codeSpace.closeAll.confirmOne", { file: baseName(dirty[0].path) })
                  : t("codeSpace.closeAll.confirm", { count: dirty.length }),
              ok: t("codeSpace.close.ok"),
              danger: true,
            }))
          )
            return;
          setSpace(EMPTY);
          if (c.inside?.shows === "both") c.inside.setShows("chat");
        })(),
    ),
    "code.nextTab": has(() => stepTab(1)),
    "code.prevTab": has(() => stepTab(-1)),
    "code.split": withFile((p) => {
      const g = groupOf(space, p);
      if (g && canSplit(space, p, g.id)) setSpace((s) => moveTab(s, p, { edge: "right", of: g.id }));
      else say(t("codeSpace.split.toast"));
    }),
    "code.changes": withFile((p) => ctx.toggleDiff(p)),
    "code.blame": has(() => {
      const on = !gitPrefs().blame;
      setGitPrefs({ blame: on });
      say(on ? t("codeSpace.blame.onToast") : t("codeSpace.blame.offToast"), true);
    }),
    "code.follow": has(toggleFollow),
    "code.revert": withFile(async (p) => {
      if (
        docs[p]?.dirty &&
        !(await askConfirm({
          ask: t("codeSpace.revert.confirm", { file: baseName(p) }),
          ok: t("common:ask.discard"),
          danger: true,
        }))
      )
        return;
      disk(p, true);
    }),
    "lsp.restart": has(() => {
      ed.current?.lspRestart(active || undefined);
      say(t("codeSpace.lsp.restartToast"));
    }),
    ...Object.fromEntries(shownTabs.map((t) => [t.command, has(() => showSide(t.id))])),
    "project.shows": () => {
      const { inside } = c;
      if (!inside) return false;
      inside.setShows(inside.shows === "chat" ? "both" : inside.shows === "both" ? "code" : "chat");
    },
    // Ctrl+B: the files at the left fold away, or come back.
    "view.sidebar": has(() => setRailed(!railed)),
  });
  // The file in front and its selection, for the chats in this view (chatRef.tsx: the reference chip, Alt+K).
  useRefSource(rootEl, {
    folder,
    active: activeTab?.at || activeTab?.web ? null : active,
    ready: !!active && docs[active]?.state === "ready",
    cursor,
    editors,
    roots: sideRoots,
    where,
    pathOf,
    hidden: isHidden,
    openAt,
    say,
  });
  // A click on a line's blame note: Source control's history shows that commit (git-history.tsx goes to it).
  const wantedN = useRef(0);
  useEffect(
    () =>
      onGitPrefs(() => {
        const w = commitWanted();
        if (w && w.n !== wantedN.current && folder && w.root === folder && Date.now() - w.at < 1000) {
          wantedN.current = w.n;
          showSide("git");
        }
      }),
    [folder],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  return { goToFile, showSide, sideRoots };
}
