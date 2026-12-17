// The working folder in the message box: its name, and a menu to change it until the chat has worked in it.
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Folder, FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import type { CodeInfo } from "../../../shared/code";
import { nameOf } from "../StepsDiff";
import { folderName } from "../files";
import { useAway } from "./useAway";

/** The working folder in the message box: its name, and (until the chat has worked in it) a menu to change it. */
export function FolderPick({
  folder,
  locked,
  recent,
  onFolder,
}: {
  folder: string | null;
  locked: boolean;
  recent: string[];
  onFolder: (f: string | null) => void;
}) {
  const { t } = useTranslation("code");
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(recent);
  const wrap = useRef<HTMLDivElement>(null);
  useAway(open, wrap, () => setOpen(false));
  // (The folders used lately, as they are now.)
  useEffect(() => {
    if (open)
      api<CodeInfo>("/api/code").then(
        (i) => setList(i.recent),
        () => {},
      );
  }, [open]);
  if (!folder)
    return (
      <span className="steps-folder none" title={t("stepsMode.folder.noneTip")}>
        <Folder /> <b>{t("stepsMode.folder.none")}</b>
      </span>
    );
  if (locked)
    return (
      <span className="steps-folder" title={folder}>
        <FolderOpen /> <b>{folderName(folder)}</b>
      </span>
    );
  const others = [...new Set([folder, ...list])];
  return (
    <div className="menu-wrap steps-folder-wrap" ref={wrap}>
      <button
        type="button"
        className={`steps-folder can${open ? " open" : ""}`}
        title={`${folder}\n${t("codeSpace.folder.changeTip")}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <FolderOpen /> <b>{folderName(folder)}</b>
        <ChevronDown />
      </button>
      {open && (
        <div className="menu up" role="listbox">
          <div className="menu-head">
            <span>{t("stepsMode.folder.head")}</span>
          </div>
          <div className="menu-list">
            {others.map((f) => (
              <button
                type="button"
                key={f}
                role="option"
                aria-selected={f === folder}
                className={`menu-item${f === folder ? " on" : ""}`}
                title={f}
                onClick={() => {
                  onFolder(f);
                  setOpen(false);
                }}
              >
                <span className="grow">
                  {nameOf(f)} <small className="steps-path">{f}</small>
                </span>
                {f === folder ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="menu-item foot"
            onClick={() => {
              onFolder(null);
              setOpen(false);
            }}
          >
            <Folder /> <span className="grow">{t("stepsMode.folder.other")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
