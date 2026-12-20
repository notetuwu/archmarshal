// The Files tab of code mode's side bar: the field that finds a file by name, then the folder's tree (with more
// folders, as a project can have, each a part that folds).
import { useTranslation } from "react-i18next";
import { ChevronRight, Search, X } from "lucide-react";
import { folderName } from "../files";
import { FileTree, FoundFiles } from "../FileTree";
import { ExtraFolder } from "../FolderSection";
import { clamp } from "./common";
import type { Core } from "./core";

export function FilesPane({ c, folder }: { c: Core; folder: string }) {
  const { t } = useTranslation("code");
  const {
    tree,
    activeTab,
    active,
    live,
    gitMap,
    gitDirs,
    isHidden,
    say,
    renamed,
    deleted,
    took,
    openFile,
    setQuery,
    hits,
    setFoundAt,
    foundAt,
    query,
    ed,
    sideTab,
    findEl,
    setIndexed,
    index,
    extras,
    inMain,
    mainOpen,
    setMainOpen,
    changes,
    indexed,
    gotFiles,
    gotGit,
    extraDisk,
    extraAll,
    openChange,
    openCommitFile,
  } = c;
  const mainTree = (
    <FileTree
      root={folder}
      tree={tree}
      active={activeTab?.at || activeTab?.web ? null : active && inMain(active) ? active : null}
      live={live}
      git={gitMap}
      gitDirs={gitDirs}
      locked={isHidden}
      onError={say}
      onRenamed={renamed}
      onDeleted={deleted}
      onOpen={(path, o) => {
        took();
        openFile(path, { pin: o.pin, diff: o.diff, focus: o.pin });
      }}
    />
  );
  const pickFound = (path: string | undefined) => {
    if (!path) return;
    took();
    setQuery("");
    openFile(path, { pin: true, focus: true });
  };
  const findKeys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFoundAt((i) => clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, hits.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pickFound(hits[foundAt]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (query) setQuery("");
      else if (active) ed.current?.focus(active);
      else e.currentTarget.blur();
    }
  };
  return (
    <div className="cs-pane" data-tab="files" hidden={sideTab !== "files"}>
      <div className="cs-find">
        <Search />
        <input
          ref={findEl}
          value={query}
          spellCheck={false}
          placeholder={t("codeSpace.find.placeholder")}
          aria-label={t("codeSpace.find.aria")}
          onChange={(e) => {
            setQuery(e.target.value);
            setFoundAt(0);
            setIndexed(true);
          }}
          onFocus={() => setIndexed(true)}
          onKeyDown={findKeys}
        />
        {query && (
          <button
            type="button"
            className="icon-btn"
            title={t("codeSpace.find.clearTip")}
            onClick={() => {
              setQuery("");
              findEl.current?.focus();
            }}
          >
            <X />
          </button>
        )}
      </div>
      {query.trim() ? (
        <FoundFiles
          query={query.trim()}
          hits={hits}
          walking={index.walking}
          at={foundAt}
          onAt={setFoundAt}
          onOpen={pickFound}
        />
      ) : !extras.length ? (
        mainTree
      ) : null}
      {extras.length > 0 && (
        <div className="cs-roots" hidden={!!query.trim()}>
          <section
            className={`cs-root${mainOpen ? " open" : ""}`}
            aria-label={t("codeSpace.root.aria", { name: folderName(folder) })}
          >
            <button
              type="button"
              className="cs-root-head"
              aria-expanded={mainOpen}
              title={`${folder}\n${t("codeSpace.root.mainTip")}`}
              onClick={() => setMainOpen((o) => !o)}
            >
              <ChevronRight className={`cs-chev${mainOpen ? " open" : ""}`} />
              <span>{folderName(folder)}</span>
              {changes > 0 && <b title={t("codeSpace.changedFiles", { count: changes })}>{changes}</b>}
            </button>
            {mainOpen && mainTree}
          </section>
          {extras.map((x) => (
            <ExtraFolder
              key={x.path}
              at={x}
              active={activeTab?.at || activeTab?.web ? null : active}
              live={live}
              locked={isHidden}
              indexed={indexed}
              onFiles={gotFiles}
              onGit={gotGit}
              onDisk={extraDisk}
              onAll={extraAll}
              onError={say}
              onRenamed={renamed}
              onDeleted={deleted}
              onChange={openChange}
              onCommitFile={openCommitFile}
              onOpen={(path, o) => {
                took();
                openFile(path, { pin: o.pin, diff: o.diff, focus: o.pin });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
