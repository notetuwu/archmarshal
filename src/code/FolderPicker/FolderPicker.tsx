// Picking the folder a chat in code mode works in: the trip planner's folder browser (its folder-picker.ts), for this
// computer's folders only, with the same look. The places down the left (home, Desktop, Documents…, the drives, and
// the folders used lately), the path along the top with Back and Up, and what's in the folder as a list (folders
// first, files greyed). A click selects a folder, a double-click (or its arrow, or Enter) goes into it. A click on the
// path's empty part turns it into a field to type or paste a path into. "New folder" makes one where you are.
import { createPortal } from "react-dom";
import { Check, Folder, FolderGit2, X } from "lucide-react";
import { useFolderPicker } from "./useFolderPicker";
import { PlacesNav } from "./PlacesNav";
import { PathBar } from "./PathBar";
import { PickerList } from "./PickerList";

export function FolderPicker({
  start,
  recent,
  words,
  onPick,
  onClose,
}: {
  /** Where it opens (the folder in use), if anywhere. */ start?: string | null;
  recent: string[];
  /** Its title (also the button's), when the folder isn't one a chat works in. */
  words?: string;
  onPick: (folder: string) => void;
  onClose: () => void;
}) {
  const p = useFolderPicker(start, onPick);
  const { t, dialog, target, selected, list, choose } = p;
  return createPortal(
    <dialog
      ref={dialog}
      className="dialog cs-dp"
      onClose={onClose}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="dp-head">
        <div>
          <h3>{words || t("folderPicker.title")}</h3>
          {!words && <p>{t("folderPicker.lead")}</p>}
        </div>
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.closeEscTip")}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
      </div>
      <div className="dp-main">
        <PlacesNav p={p} recent={recent} />
        <div className="dp-pane">
          <PathBar p={p} />
          <PickerList p={p} />
        </div>
      </div>
      <div className="dp-foot">
        <span className="dp-sel">
          {target ? (
            <>
              <Folder />
              <span className="dp-sel-name" title={target}>
                {target}
              </span>
              {!selected && list?.git && (
                <span className="dp-tag" title={t("folderPicker.gitTip")}>
                  <FolderGit2 /> git
                </span>
              )}
            </>
          ) : (
            <span className="dp-hint">{t("folderPicker.hint")}</span>
          )}
        </span>
        <span className="dp-acts">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            {t("common:actions.cancel")}
          </button>
          <button type="button" className="btn primary" disabled={!target} onClick={choose}>
            <Check /> {words || t("folderPicker.open")}
          </button>
        </span>
      </div>
    </dialog>,
    document.body,
  );
}
