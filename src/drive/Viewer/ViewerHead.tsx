// The head of Drive's viewer: the file's name, where it is among the folder's own (with the arrows), Edit, or Save
// and Cancel while a text is edited, and the buttons that put it beside the list or in a window, and close it.
import { AppWindow, Check, ChevronLeft, ChevronRight, Columns2, Pencil, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ViewItem } from "./types";

export function ViewerHead({
  item,
  at,
  count,
  editing,
  canEdit,
  beside,
  onStep,
  onEdit,
  onSave,
  onCancel,
  onBeside,
  onClose,
}: {
  item: ViewItem;
  at: number;
  count: number;
  editing: boolean;
  /** A text that was read, and may be changed here (not by a guest). */
  canEdit: boolean;
  beside: boolean;
  onStep: (d: number) => void;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onBeside: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("drive");
  return (
    <>
      <h3 title={item.name}>{item.name}</h3>
      {count > 1 && <span className="muted small">{t("viewer.of", { at: at + 1, count })}</span>}
      {count > 1 && (
        <button
          type="button"
          className="icon-btn"
          title={t("viewer.prevTip")}
          disabled={at === 0 || editing}
          onClick={() => onStep(-1)}
        >
          <ChevronLeft />
        </button>
      )}
      {count > 1 && (
        <button
          type="button"
          className="icon-btn"
          title={t("viewer.nextTip")}
          disabled={at === count - 1 || editing}
          onClick={() => onStep(1)}
        >
          <ChevronRight />
        </button>
      )}
      {canEdit && !editing && (
        <button type="button" className="icon-btn" title={t("viewer.editTip")} onClick={onEdit}>
          <Pencil />
        </button>
      )}
      {editing && (
        <>
          <button type="button" className="btn primary small" onClick={onSave}>
            <Check />
            {t("viewer.save")}
          </button>
          <button type="button" className="btn small" onClick={onCancel}>
            {t("common:actions.cancel")}
          </button>
        </>
      )}
      <button
        type="button"
        className="icon-btn"
        title={beside ? t("viewer.windowTip") : t("viewer.besideTip")}
        onClick={onBeside}
      >
        {beside ? <AppWindow /> : <Columns2 />}
      </button>
      <button type="button" className="icon-btn" title={t("viewer.closeTip")} onClick={onClose}>
        <X />
      </button>
    </>
  );
}
