// The toast after a move, a copy or files brought in, with Undo.
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Check, LoaderCircle, Undo2, X } from "lucide-react";

/** "Moved", with a way back: the kit's toast, over whatever is open. */
export function DoneToast({
  text,
  busy,
  onUndo,
  onClose,
}: {
  text: string;
  busy?: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("code");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      ref.current?.showPopover();
    } catch {
      /* an old browser: it shows as it is */
    }
  }, []);
  return (
    <div className="toasts cs-moved" popover="manual" ref={ref}>
      <div className="toast" role="status">
        {busy ? <LoaderCircle className="spin" /> : <Check />}
        <span>{text}</span>
        {onUndo && (
          <button type="button" className="btn small" onClick={onUndo}>
            <Undo2 /> {t("common:actions.undo")}
          </button>
        )}
        {!busy && (
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        )}
      </div>
    </div>
  );
}
