// Adding and removing drives: the drives you have, then the disks of this computer not added yet (one click, the whole
// disk), then a single folder by its path; and the folders other people shared (SharedDrives.tsx). What's shared with other people lives in Settings → Sharing
// (src/Settings/pages/SharingSettings/). A drive's colour and name are on its right click in the left bar.
import { FolderPlus, HardDrive, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveInfo } from "../../shared/drive";
import { del, get, send } from "./api";
import { useDrive } from "./context";
import { NameDialog } from "./NameDialog";
import { SharedDrives } from "./SharedDrives";

const same = (a: string, b: string) =>
  a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

export function DriveSettings({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("drive");
  const { state, refresh, toast } = useDrive();
  const [disks, setDisks] = useState<string[] | null>(null),
    [system, setSystem] = useState("");
  const [path, setPath] = useState(""),
    [name, setName] = useState("");
  const [renaming, setRenaming] = useState<DriveInfo | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    box.current?.showModal();
    box.current?.focus();
  }, []);
  useEffect(() => {
    get<{ available: string[]; system: string }>("/available").then(
      (r) => {
        setDisks(r.available);
        setSystem(r.system);
      },
      () => setDisks([]),
    );
  }, []);
  const fail = (e: unknown) => toast((e as Error).message, true);
  const add = (n: string, p: string) =>
    send("/drives", { name: n, path: p }).then(() => {
      setPath("");
      setName("");
      refresh();
      toast(t("settings.added"));
    }, fail);
  const own = state.drives.filter((d) => !d.shared);
  const free = (disks || []).filter((d) => !own.some((x) => same(x.path, d)));
  return (
    <dialog
      ref={box}
      tabIndex={-1}
      className="dialog wide dv-settings"
      onCancel={onClose}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{t("settings.title")}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.closeEscTip")} onClick={onClose}>
            <X />
          </button>
        </div>
        <h4 className="dv-set-h">{t("settings.yours")}</h4>
        <div className="box dv-set-list">
          {own.map((d) => (
            <div key={d.id} className="dv-set-row">
              <HardDrive style={{ color: d.color }} />
              <span className="dv-set-name">
                <b>{d.name}</b>
                <small>{d.path}</small>
              </span>
              <button
                type="button"
                className="icon-btn"
                title={t("settings.renameTip", { name: d.name })}
                onClick={() => setRenaming(d)}
              >
                <Pencil />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t("settings.removeTip", { name: d.name })}
                onClick={() => void del(`/drives?id=${encodeURIComponent(d.id)}`).then(refresh, fail)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {!own.length && <p className="muted small">{t("settings.none")}</p>}
        </div>
        <SharedDrives onRename={setRenaming} />
        <h4 className="dv-set-h">{t("settings.disks")}</h4>
        <div className="box dv-set-list">
          {disks === null ? (
            <p className="muted small">{t("loading")}</p>
          ) : (
            free.map((d) => (
              <div key={d} className="dv-set-row">
                <HardDrive />
                <span className="dv-set-name">
                  <b>{d.replace(/\\$/, "")}</b>
                  <small>{t("settings.wholeDisk")}</small>
                </span>
                <button type="button" className="btn small" onClick={() => void add("", d)}>
                  <Plus />
                  {t("settings.add")}
                </button>
              </div>
            ))
          )}
          {disks !== null && !free.length && <p className="muted small">{t("settings.allAdded")}</p>}
          {system && <p className="muted small">{t("settings.systemDisk", { disk: system.replace(/\\$/, "") })}</p>}
        </div>
        <h4 className="dv-set-h">{t("settings.folder")}</h4>
        <div className="dv-set-folder">
          <label className="field">
            {t("settings.folderPath")}
            <input
              value={path}
              placeholder={t("settings.folderPlaceholder")}
              spellCheck={false}
              onChange={(e) => setPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && path.trim()) void add(name, path);
              }}
            />
          </label>
          <label className="field">
            {t("settings.folderName")}
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className="btn" disabled={!path.trim()} onClick={() => void add(name, path)}>
            <FolderPlus />
            {t("settings.addFolder")}
          </button>
        </div>
        <p className="muted small">{t("settings.about")}</p>
      </div>
      {renaming && (
        <NameDialog
          title={t("side.renameDrive")}
          label={t("dialog.name")}
          initial={renaming.name}
          submit={t("dialog.rename")}
          onClose={() => setRenaming(null)}
          onDone={(n) => send("/drives/rename", { id: renaming.id, name: n }).then(refresh, fail)}
        />
      )}
    </dialog>
  );
}
