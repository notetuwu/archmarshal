// What's in the folder, as the picker lists it: a new folder being named, then the folders (a click selects, a
// double-click or the arrow goes in), then the files, greyed.
import { ChevronRight, File, Folder, TriangleAlert } from "lucide-react";
import { fmtSize } from "../files";
import { placeIcon, when } from "./places";
import type { Picker } from "./useFolderPicker";

export function PickerList({ p }: { p: Picker }) {
  const { t, listRef, naming, makeFolder, error, at, list, folders, files, selected, setSelected, go, choose, up } = p;
  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== listRef.current) return;
    const i = folders.findIndex((f) => f.path === selected);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = folders[Math.max(0, Math.min(folders.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) {
        setSelected(next.path);
        requestAnimationFrame(() => listRef.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (i >= 0) go(folders[i].path);
      else choose();
    } else if (e.key === "Backspace" && at) {
      e.preventDefault();
      up();
    }
  };
  return (
    <>
      <div className="dp-cols">
        <span>{t("folderPicker.cols.name")}</span>
        <span>{t("folderPicker.cols.modified")}</span>
        <span>{t("folderPicker.cols.size")}</span>
      </div>
      <div
        className="dp-list"
        ref={listRef}
        tabIndex={0}
        role="listbox"
        aria-label={t("folderPicker.listAria")}
        onKeyDown={keys}
      >
        {naming && (
          <div className="dp-row">
            <span className="dp-name">
              <Folder />
              <input
                className="dp-new"
                autoFocus
                spellCheck={false}
                aria-label={t("folderPicker.newNameAria")}
                placeholder={t("folderPicker.newFolder")}
                onBlur={(e) => makeFolder(e.currentTarget.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.currentTarget.value = "";
                    e.currentTarget.blur();
                  }
                }}
              />
            </span>
            <span />
            <span />
          </div>
        )}
        {error ? (
          <p className="dp-msg warn">
            <TriangleAlert /> {error}
          </p>
        ) : at === null || (at !== "" && !list) ? (
          <p className="dp-msg">{t("folderPicker.loading")}</p>
        ) : !folders.length && !files.length && !naming ? (
          <p className="dp-msg">{at ? t("folderPicker.empty") : t("folderPicker.noPlaces")}</p>
        ) : (
          <>
            {folders.map((f) => {
              const Icon = f.place ? placeIcon(f.place) : Folder;
              return (
                <div
                  key={f.path}
                  role="option"
                  aria-selected={f.path === selected}
                  className={`dp-row${f.path === selected ? " sel" : ""}`}
                  title={f.path}
                  onClick={() => setSelected(f.path)}
                  onDoubleClick={() => go(f.path)}
                >
                  <span className="dp-name">
                    <Icon />
                    <span>{f.name}</span>
                  </span>
                  <span>{when(f.modified)}</span>
                  <span>
                    <button
                      type="button"
                      className="dp-go"
                      tabIndex={-1}
                      title={t("folderPicker.openTip", { name: f.name })}
                      onClick={(e) => {
                        e.stopPropagation();
                        go(f.path);
                      }}
                    >
                      <ChevronRight />
                    </button>
                  </span>
                </div>
              );
            })}
            {files.map((f) => (
              <div key={f.path} className="dp-row file" title={f.path}>
                <span className="dp-name">
                  <File />
                  <span>{f.name}</span>
                </span>
                <span>{when(f.modified)}</span>
                <span>{f.size != null ? fmtSize(f.size) : ""}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
