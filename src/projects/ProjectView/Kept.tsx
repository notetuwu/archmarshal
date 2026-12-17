// Which files the model can't read or change, a dialog from the project's menu: the patterns, one to a line, and the
// way back to the usual ones.
import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { TriangleAlert, X } from "lucide-react";
import { DEFAULT_HIDE } from "../../../shared/projects";

/** Which files the model can't read or change: the patterns, one to a line, to change; and the way back to the usual
 *  ones (keys, passwords, databases, backups). */
export function Kept({
  hide,
  error,
  onSave,
  onClose,
}: {
  hide?: string[];
  error: string;
  onSave: (hide: string[] | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const [text, setText] = useState((hide ?? DEFAULT_HIDE).join("\n"));
  const list = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
    usual = list.join("\n") === DEFAULT_HIDE.join("\n");
  return (
    <dialog
      ref={dialog}
      className="dialog pj-kept"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="dialog-in"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(usual ? null : list);
        }}
      >
        <div className="dialog-head">
          <h3>{t("kept.title")}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <p className="muted pj-kept-say">{t("kept.hint")}</p>
        <label className="field">
          <span>
            <Trans t={t} i18nKey="kept.patterns" components={{ code: <code /> }} />
          </span>
          <textarea
            value={text}
            rows={Math.min(14, Math.max(6, list.length + 1))}
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {!list.length && (
          <div className="msg-error">
            <TriangleAlert /> <span>{t("kept.emptyWarning")}</span>
          </div>
        )}
        {error && (
          <div className="msg-error">
            <TriangleAlert /> <span>{error}</span>
          </div>
        )}
        <div className="dialog-foot">
          <button type="button" className="btn" disabled={usual} onClick={() => setText(DEFAULT_HIDE.join("\n"))}>
            {t("kept.restore")}
          </button>
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className="btn primary">
            {t("common:actions.save")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
