// A small window picking one colour (a drive's, a folder's): the kit's dialog, not the browser's prompt, with the
// free colour input the kit styles (kit/kit.css). With `allowClear`, a "No colour" button takes the colour away
// (onDone is given null); without it, saving gives the picked hex.
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function ColourDialog({
  title,
  initial,
  allowClear = false,
  onClose,
  onDone,
}: {
  title: string;
  initial: string;
  allowClear?: boolean;
  onClose: () => void;
  onDone: (color: string | null) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [color, setColor] = useState(initial);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    box.current?.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      className="dialog"
      onCancel={onClose}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{title}</h3>
          <button
            type="button"
            className="icon-btn"
            tabIndex={-1}
            title={t("common:actions.cancelEscTip")}
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        <div className="dv-colour">
          <input type="color" aria-label={title} value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
        <div className="dialog-foot">
          <span className="fill" />
          {allowClear && (
            <button type="button" className="btn" onClick={() => void onDone(null).finally(onClose)}>
              {t("drive:dialog.noColour")}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="button" className="btn primary" onClick={() => void onDone(color).finally(onClose)}>
            {t("common:actions.save")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
