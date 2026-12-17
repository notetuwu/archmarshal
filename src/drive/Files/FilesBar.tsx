// The file list's toolbar: the left bar's button (narrow windows), back, forward, up, the path as crumbs, search,
// refresh, list or grid, new folder and upload (where the folder takes uploads).
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Menu,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { Fragment, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDrive } from "../context";
import { FileGlyph } from "../FileGlyph";
import { GUEST } from "../guest";

export function FilesBar({
  find,
  setFind,
  grid,
  setGrid,
  canMkdir,
  onNewFolder,
}: {
  find: string;
  setFind: (v: string) => void;
  grid: boolean;
  setGrid: (v: boolean) => void;
  canMkdir: boolean;
  onNewFolder: () => void;
}) {
  const { t } = useTranslation("drive");
  const { state, sel, go, up, back, fwd, canBack, canFwd, openSide, changed, canUpload, uploadInto } = useDrive();
  const drive = state.drives.find((d) => d.id === sel.drive);
  const crumbs = sel.rel ? sel.rel.split("/") : [];
  const filePick = useRef<HTMLInputElement>(null);
  return (
    <div className="dv-bar">
      <button type="button" className="icon-btn dv-menu" title={t("bar.menuTip")} onClick={openSide}>
        <Menu />
      </button>
      <button type="button" className="icon-btn" title={t("bar.backTip")} disabled={!canBack} onClick={back}>
        <ArrowLeft />
      </button>
      <button type="button" className="icon-btn" title={t("bar.forwardTip")} disabled={!canFwd} onClick={fwd}>
        <ArrowRight />
      </button>
      <button type="button" className="icon-btn" title={t("bar.upTip")} disabled={!sel.rel} onClick={up}>
        <ArrowUp />
      </button>
      <nav className="dv-crumbs">
        <button
          type="button"
          className="dv-crumb dv-crumb-drive"
          title={drive?.path}
          onClick={() => go({ drive: sel.drive, rel: "" })}
        >
          {GUEST ? (
            <FileGlyph name={drive?.name || ""} kind="" dir={!/\.[^.]+$/.test(drive?.name || "")} full size={16} />
          ) : (
            <HardDrive style={drive ? { color: drive.color } : undefined} />
          )}
          {drive?.name}
        </button>
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            <ChevronRight className="dv-crumb-sep" />
            <button
              type="button"
              className="dv-crumb"
              onClick={() => go({ drive: sel.drive, rel: crumbs.slice(0, i + 1).join("/") })}
            >
              {c}
            </button>
          </Fragment>
        ))}
      </nav>
      <span className="fill" />
      <label className="dv-find">
        <Search />
        <input placeholder={t("bar.findPlaceholder")} value={find} onChange={(e) => setFind(e.target.value)} />
        {find && (
          <button type="button" className="icon-btn" title={t("bar.clearTip")} onClick={() => setFind("")}>
            <X />
          </button>
        )}
      </label>
      <button type="button" className="icon-btn" title={t("bar.refreshTip")} onClick={changed}>
        <RefreshCw />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={grid ? t("bar.listTip") : t("bar.gridTip")}
        onClick={() => setGrid(!grid)}
      >
        {grid ? <List /> : <LayoutGrid />}
      </button>
      {canMkdir && (
        <button type="button" className="icon-btn" title={t("bar.newFolderTip")} onClick={onNewFolder}>
          <FolderPlus />
        </button>
      )}
      {canUpload && (
        <button
          type="button"
          className="btn primary small"
          title={t("bar.uploadTip")}
          onClick={() => filePick.current?.click()}
        >
          <Upload />
          {t("bar.upload")}
        </button>
      )}
      <input
        ref={filePick}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void uploadInto(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
