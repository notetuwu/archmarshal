// A project's page, its state put together from the use*.ts files beside it: the tiles and their tabs, the chats and
// what each is doing, the project as the server keeps it, what's in sight, and the parts the page hands down.
import { useAutomations } from "../automations";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectLayout } from "../../../shared/projects";
import { baseName, callFolder } from "../../code/files";
import { activeOf } from "../../code/space";
import { InsideProject } from "../inside";
import { helpersOf } from "../parts";
import { deleteChat } from "../Overview";
import { homeOf } from "./home";
import { officeTab } from "./office-tab";
import { tilesCtx } from "./tiles-ctx";
import { HOME, type PChat, type Props } from "./types";
import { useChatList } from "./useChatList";
import { useChatModels } from "./useChatModels";
import { useClosed } from "./useClosed";
import { useCreate } from "./useCreate";
import { useDetail } from "./useDetail";
import { useFront } from "./useFront";
import { useHosts } from "./useHosts";
import { useRecentFiles } from "./useRecentFiles";
import { useRuns } from "./useRuns";
import { useShows } from "./useShows";
import { useSight } from "./useSight";
import { useStands } from "./useStands";
import { useTestsCommand } from "./useTestsCommand";
import { useTiles } from "./useTiles";

export function usePage(props: Props & { layout: ProjectLayout }) {
  const { project, models, model, show, onChatsChanged, layout } = props;
  const { t } = useTranslation("projects");
  // With the project's own side bar the page may show only the code: its chats are out of sight then.
  const frame = useContext(InsideProject),
    ownBar = frame.layout.side === "project";
  const { shows, setShows } = useShows(project.id, frame.layout.opens, props.hidden);
  const hidden = props.hidden || (ownBar && shows === "code");
  const { said, refresh, loops, runs, working } = useRuns();
  const chats = project.chats,
    byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const family = useMemo(() => helpersOf(project), [project]);
  const tiles = useTiles(project.id, layout, byId);
  const { chatOf, homeDraft, space, setSpace, openChat } = tiles;
  const { acts, opened, openFile, told, hosts, host, keys, inSight } = useHosts(space, homeDraft);
  // (A chat handed over as the page is made is opened too: App clears it when a project opens without one.)
  const shown = useRef(0);
  useEffect(() => {
    if (show && show.n !== shown.current) {
      shown.current = show.n;
      if (show.chat) openChat(show.chat);
      if (show.file) openFile(show.file);
      if (show.tab) tiles.showTab(show.tab);
    }
  }, [show, openChat]); // eslint-disable-line react-hooks/exhaustive-deps
  const { closed, close, deleteClosed, keep } = useClosed({ setSpace, byId, chatOf, working, refresh, onChatsChanged });
  const detail = useDetail(project, refresh);
  const { defaults, folders, hide, note, change } = detail;
  const [keeping, setKeeping] = useState(false);
  // The project's tests (tests/): their settings' dialog, and the head's pop-up opened by the palette's command.
  const tests = detail.detail?.tests?.command ? detail.detail.tests : null;
  const [testing, setTesting] = useState(false);
  const pjEl = useRef<HTMLDivElement>(null);
  const showTests = useTestsCommand(pjEl, project.id, tests);
  const automations = useAutomations(pjEl);
  const { able, modelOf, pick } = useChatModels({
    projectId: project.id,
    models,
    model,
    defaultModel: defaults?.model,
    byId,
    chatOf,
  });
  const apartOf = (c?: PChat) => !!c && c.place.kind === "worktree" && !c.place.ended;
  // (The files' side shows a separate copy under the project's name, not under its folder's.)
  for (const c of project.chats)
    if (apartOf(c)) callFolder(c.place.path, t("page.copyFolder", { name: baseName(project.folder) }));
  const at = activeOf(space) || HOME,
    atKey = at === HOME ? homeDraft : at,
    here = byId.get(chatOf(atKey));
  useStands({ id: project.id, hidden: props.hidden, at, onReady: frame.onReady });
  const folder = apartOf(here) ? here!.place.path : project.folder;
  const othersBusy = chats.some((c) => runs[c.id]?.state === "working");
  const { create, started } = useCreate({ projectId: project.id, refresh, ...tiles });
  const sights = useSight({ projectId: project.id, layout, hidden, space, chatOf });
  const { seenAt, leftAt, sight } = sights;
  // What's in front, for what a turn tells the model of where the person is (useFront.ts).
  const frontFile = useRef(""),
    tellFront = useRef(() => {});
  const recentFiles = useRecentFiles({ project, layout, frontFile, tellFront, ...sights });
  useFront({ project, hidden, at, atKey, byId, chatOf, frontFile, tellFront });
  const list = useChatList({ ...tiles, pjEl, chats, refresh, runs, seenAt, leftAt, sight, at, hosts, byId });
  const { titleOf, renameOf, entryOf, goTo } = list;

  // The Overview: its head (above the message box) and the rest (under it).
  const { head, home } = homeOf(
    {
      project,
      runs,
      loops,
      models,
      family,
      opened: seenAt,
      left: leftAt,
      inSight: new Set(sight),
      files: recentFiles,
      shown: !hidden && inSight(homeDraft),
      onOpen: openChat,
      onBeside: tiles.openBeside,
      onOpenFile: openFile,
    },
    {
      folders,
      hide,
      note,
      onAddFolder: detail.addFolder,
      onDropFolder: detail.dropFolder,
      onKept: () => setKeeping(true),
    },
    refresh,
    onChatsChanged,
  );
  const deleteOne = (chat: string) => void deleteChat(chat).then(() => (refresh(), onChatsChanged?.()));
  const ctx = tilesCtx({
    space,
    setSpace,
    runs,
    chatOf,
    deleteOne,
    host,
    title: titleOf,
    rename: renameOf,
    entry: entryOf,
    go: goTo,
    close,
    add: tiles.add,
  });
  const officeModel = [defaults?.model, model].find(able) || model;
  const office = officeTab({
    project,
    runs,
    seenAt,
    leftAt,
    sight,
    hidden: props.hidden,
    models,
    officeModel,
    office: detail.detail?.office,
    change,
    openChat,
    refresh,
    onChatsChanged,
  });
  return {
    frame,
    ownBar,
    shows,
    setShows,
    hidden,
    ...sights,
    said,
    refresh,
    runs,
    working,
    byId,
    tiles,
    acts,
    opened,
    told,
    host,
    keys,
    inSight,
    closed,
    deleteClosed,
    keep,
    detail,
    keeping,
    setKeeping,
    tests,
    testing,
    setTesting,
    pjEl,
    showTests,
    automations,
    modelOf,
    pick,
    at,
    atKey,
    folder,
    othersBusy,
    create,
    started,
    list,
    head,
    home,
    ctx,
    office,
    deleteOne,
  };
}
