// A small window asking for a name (a new folder, a drive renamed): the kit's dialog, not the browser's prompt.
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function NameDialog({
  title,
  label,
  placeholder,
  initial = "",
  submit,
  onClose,
  onDone,
}: {
  title: string;
  label: string;
  placeholder?: string;
  initial?: string;
  submit: string;
  onClose: () => void;
  onDone: (name: string) => Promise<unknown>;
}) {
  const { t } = useTranslation("common");
  const [name, setName] = useState(initial);
  const box = useRef<HTMLDialogElement>(null),
    field = useRef<HTMLInputElement>(null);
  // (The field has the keyboard, not the close button: no ring on the ×.)
  useEffect(() => {
    box.current?.showModal();
    field.current?.focus();
    field.current?.select();
  }, []);
  const go = () => {
    const n = name.trim();
    if (n) void onDone(n).finally(onClose);
  };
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
          <button type="button" className="icon-btn" tabIndex={-1} title={t("actions.cancelEscTip")} onClick={onClose}>
            <X />
          </button>
        </div>
        <label className="field">
          {label}
          <input
            ref={field}
            value={name}
            placeholder={placeholder}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") go();
            }}
          />
        </label>
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("actions.cancel")}
          </button>
          <button type="button" className="btn primary" disabled={!name.trim()} onClick={go}>
            {submit}
          </button>
        </div>
      </div>
    </dialog>
  );
}
