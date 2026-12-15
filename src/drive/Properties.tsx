// What a file or folder is: its kind, where it is, what it holds, when it was made and changed; and a Sharing tab
// that says sharing comes later. The kit's dialog with its tabs.
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry } from "../../shared/drive";
import { fmtSize, fmtWhen, get, q, typeName } from "./api";
import { FileGlyph } from "./FileGlyph";

export function Properties({ drive, driveName, drivePath, dir, entry, onClose }: { drive: string; driveName: string; drivePath: string; dir: string; entry: DriveEntry | null; onClose: () => void }) {
  const { t } = useTranslation("drive");
  const [tab, setTab] = useState<"general" | "sharing">("general");
  const [counts, setCounts] = useState<{ dirs: number; files: number } | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  // (The dialog itself has the keyboard, so no button wears a focus ring when it opens.)
  useEffect(() => { box.current?.showModal(); box.current?.focus(); }, []);
  const isDir = !entry || entry.dir;
  const folder = entry ? (entry.dir ? (dir ? `${dir}/${entry.name}` : entry.name) : dir) : dir;
  useEffect(() => {
    if (!isDir) return;
    let live = true;
    get<{ entries: DriveEntry[] }>(`/list${q(drive)}&dir=${encodeURIComponent(folder)}`).then((r) => { if (live) setCounts({ dirs: r.entries.filter((e) => e.dir).length, files: r.entries.filter((e) => !e.dir).length }); }, () => {});
    return () => { live = false; };
  }, [drive, folder, isDir]);
  const name = entry ? entry.name : dir.split("/").pop() || driveName;
  const sep = drivePath.includes("\\") ? "\\" : "/";
  const where = [drivePath.replace(/[\\/]+$/, ""), ...(entry ? dir : dir.split("/").slice(0, -1).join("/")).split("/").filter(Boolean)].join(sep);
  return (
    <dialog ref={box} tabIndex={-1} className="dialog wide dv-props" onCancel={onClose} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog-in">
        <div className="dialog-head">
          <FileGlyph name={name} kind={entry?.kind || "folder"} dir={isDir} full={entry ? entry.hasKids : true} size={28} />
          <h3>{name}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.closeEscTip")} onClick={onClose}><X /></button>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "general"} className={tab === "general" ? "on" : ""} onClick={() => setTab("general")}>{t("props.general")}</button>
          <button type="button" role="tab" aria-selected={tab === "sharing"} className={tab === "sharing" ? "on" : ""} onClick={() => setTab("sharing")}>{t("props.sharing")}</button>
        </div>
        {tab === "general" ? (
          <dl className="dv-facts">
            <dt>{t("props.type")}</dt><dd>{typeName({ name, dir: isDir, kind: entry?.kind || "folder" })}</dd>
            <dt>{t("props.location")}</dt><dd>{where}</dd>
            {isDir
              ? <><dt>{t("props.contains")}</dt><dd>{counts ? t("props.containsCount", { folders: t("props.folders", { count: counts.dirs }), files: t("props.files", { count: counts.files }) }) : "…"}</dd></>
              : <><dt>{t("props.size")}</dt><dd>{fmtSize(entry!.size)}</dd></>}
            {entry && <><dt>{t("props.created")}</dt><dd>{fmtWhen(entry.ctime)}</dd><dt>{t("props.modified")}</dt><dd>{fmtWhen(entry.mtime)}</dd></>}
          </dl>
        ) : <p className="muted">{t("props.sharingLater")}</p>}
      </div>
    </dialog>
  );
}
