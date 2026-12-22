// A project's page once it's known how it was left: its head (PageHead.tsx), the folder and files at the left
// (CodeSpace) and the chats at the right, tiled (ChatTiles), each tab's chat in an element of its own (ChatHost.tsx).
// Its state is put together in usePage.ts.
import type { ProjectLayout } from "../../../shared/projects";
import { CodeSpace } from "../../code/CodeSpace";
import { ChatTiles } from "../ChatTiles";
import { ChatHost } from "./ChatHost";
import { ClosedToast } from "./ClosedToast";
import { Dialogs } from "./Dialogs";
import { PageHead } from "./PageHead";
import { insideTab } from "./inside-tab";
import { HOME, type Props } from "./types";
import { usePage } from "./usePage";

export function ProjectPage(props: Props & { layout: ProjectLayout }) {
  const { project } = props;
  const p = usePage(props);
  const { tiles, list, detail, runs, said, working, refresh, byId, at, atKey, folder, othersBusy } = p;
  const { acts, opened, told, host, keys, inSight, modelOf, pick, create, started, head, home } = p;
  const { titleOf, renameOf, goTo } = list;
  const { space, setSpace, chatOf, made, homeDraft } = tiles;
  const { folders, hide, defaults } = detail;
  const pageHead = (
    <PageHead
      project={project}
      inside={p.ownBar ? { shows: p.shows, setShows: p.setShows, named: p.frame.out } : undefined}
      space={space}
      setSpace={setSpace}
      tests={p.tests}
      showTests={p.showTests}
      onTests={() => p.setTesting(true)}
      switcher={{
        at,
        runs,
        chatOf,
        titleOf,
        renameOf,
        openCount: list.openKeys.length,
        switchGroups: list.switchGroups,
        goTo,
        goHome: tiles.goHome,
      }}
      menu={{
        folders,
        onAddFolder: detail.addFolder,
        onDropFolder: detail.dropFolder,
        onAutomations: () => p.automations.setOpen(true),
        onKept: () => p.setKeeping(true),
      }}
    />
  );
  return (
    <div className={`pj${p.ownBar && !p.frame.layout.chatTabs ? " no-tabs" : ""}`} hidden={props.hidden} ref={p.pjEl}>
      {!p.ownBar && pageHead}
      <div className="steps-space pj-space">
        <CodeSpace
          folder={folder}
          onFolder={() => {}}
          locked
          named={project.name}
          activity={acts[atKey] || null}
          open={opened}
          busy={working(chatOf(atKey))}
          folders={folders}
          hide={hide}
          office={p.office}
          inside={
            p.ownBar
              ? insideTab({
                  ...p,
                  project,
                  front: at === HOME ? "" : chatOf(at),
                  atHome: at === HOME,
                  head: pageHead,
                  goHome: tiles.goHome,
                  add: () => tiles.add(),
                  openChat: goTo,
                  rename: list.renameChat,
                  remove: p.deleteOne,
                })
              : undefined
          }
        >
          <ChatTiles ctx={p.ctx} />
        </CodeSpace>
      </div>
      {keys.map((key) => (
        <ChatHost
          key={key}
          el={host(key)}
          chatKey={key}
          chat={byId.get(chatOf(key))}
          made={!!made[key]}
          isHome={key === homeDraft}
          page={props}
          hidden={p.hidden || !inSight(key)}
          model={modelOf(key)}
          onModel={(m) => pick(key, m)}
          run={chatOf(key) ? said[chatOf(key)] : undefined}
          told={told(key)}
          allow={defaults?.allow}
          create={create(key)}
          started={started(key)}
          othersBusy={othersBusy}
          busy={working(chatOf(key))}
          head={head}
          home={home}
          refresh={refresh}
        />
      ))}
      {p.closed && <ClosedToast closed={p.closed} onDelete={p.deleteClosed} onKeep={p.keep} />}
      <Dialogs
        detail={detail}
        project={project}
        automations={p.automations}
        testing={p.testing}
        setTesting={p.setTesting}
        keeping={p.keeping}
        setKeeping={p.setKeeping}
      />
    </div>
  );
}
