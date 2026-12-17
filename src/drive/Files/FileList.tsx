// The things in the file list: "Loading…", "Empty" or "Nothing found", else a grid of previews or a table with
// column heads, each in its groups (by type or month, with a head and a count).
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry, DriveSortKey } from "../../../shared/drive";
import { fmtSize, fmtWhen, thumbUrl, typeName } from "../api";
import { useDrive } from "../context";
import { FileGlyph } from "../FileGlyph";
import { ColumnHead } from "./ColumnHead";
import { EntryName } from "./EntryName";
import type { Cols } from "./prefs";
import type { RowEvents } from "./rows";
import type { FileActions } from "./useFileActions";

export function FileList({
  entries,
  groups,
  find,
  grid,
  selected,
  dragged,
  dropOn,
  colours,
  rowEvents,
  act,
  sortKeys,
  sortBy,
  cols,
  setCols,
}: {
  entries: DriveEntry[] | null;
  groups: { label: string; items: DriveEntry[] }[];
  find: string;
  grid: boolean;
  selected: Set<string>;
  dragged: Set<string>;
  dropOn: string | null;
  colours: Record<string, string>;
  rowEvents: RowEvents;
  act: FileActions;
  sortKeys: DriveSortKey[];
  sortBy: (by: DriveSortKey["by"], add: boolean) => void;
  cols: Cols;
  setCols: React.Dispatch<React.SetStateAction<Cols>>;
}) {
  const { t } = useTranslation("drive");
  const { sel } = useDrive();
  const { rel } = act;
  const head = (by: DriveSortKey["by"]) => (
    <ColumnHead by={by} sortKeys={sortKeys} sortBy={sortBy} cols={cols} setCols={setCols} />
  );
  const colsStyle = {
    "--dv-date": `${cols.date}px`,
    "--dv-type": `${cols.type}px`,
    "--dv-size": `${cols.size}px`,
  } as React.CSSProperties;

  return !entries ? (
    <div className="empty">{t("loading")}</div>
  ) : !entries.length ? (
    <div className="empty">{find ? t("list.nothingFound", { q: find }) : t("list.empty")}</div>
  ) : grid ? (
    groups.map((g) => (
      <Fragment key={g.label}>
        {g.label && (
          <div className="dv-group">
            {g.label}
            <span>{g.items.length}</span>
          </div>
        )}
        <div className="dv-grid">
          {g.items.map((e) => (
            <div
              key={e.name}
              role="button"
              tabIndex={-1}
              className={`dv-cell${selected.has(e.name) ? " on" : ""}${dragged.has(e.name) ? " dragged" : ""}${dropOn === e.name ? " drop" : ""}`}
              title={e.name}
              {...rowEvents(e)}
            >
              <span className="dv-pic">
                {e.kind === "image" ? (
                  <img
                    src={thumbUrl(sel.drive, rel(e.name))}
                    loading="lazy"
                    alt=""
                    draggable={false}
                    onError={(ev) => {
                      (ev.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                ) : (
                  <FileGlyph
                    name={e.name}
                    kind={e.kind}
                    dir={e.dir}
                    full={e.hasKids}
                    size={40}
                    color={colours[rel(e.name)]}
                  />
                )}
              </span>
              <EntryName e={e} act={act} />
              <small>{e.dir ? t("list.folderSub") : fmtSize(e.size)}</small>
            </div>
          ))}
        </div>
      </Fragment>
    ))
  ) : (
    <div className="dv-table" style={colsStyle}>
      <div className="dv-head">
        {head("name")}
        {head("date")}
        {head("type")}
        {head("size")}
      </div>
      {groups.map((g) => (
        <Fragment key={g.label}>
          {g.label && (
            <div className="dv-group">
              {g.label}
              <span>{g.items.length}</span>
            </div>
          )}
          {g.items.map((e) => (
            <div
              key={e.name}
              className={`dv-row${selected.has(e.name) ? " on" : ""}${dragged.has(e.name) ? " dragged" : ""}${dropOn === e.name ? " drop" : ""}`}
              {...rowEvents(e)}
            >
              <span className="dv-c-name">
                <FileGlyph name={e.name} kind={e.kind} dir={e.dir} full={e.hasKids} color={colours[rel(e.name)]} />
                <EntryName e={e} act={act} />
              </span>
              <span className="dv-c-quiet">{fmtWhen(e.mtime)}</span>
              <span className="dv-c-quiet">{typeName(e)}</span>
              <span className="dv-c-quiet dv-c-size">{e.dir ? "" : fmtSize(e.size)}</span>
            </div>
          ))}
        </Fragment>
      ))}
    </div>
  );
}
