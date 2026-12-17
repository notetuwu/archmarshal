// The question when a name is taken where something is going (a move, a copy, files brought in).
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { Taken } from "./types";

/** A name is taken where something is going: replace what's there, keep both, or leave it. */
export function TakenDialog({
  title,
  text,
  noReplace,
  onAnswer,
}: {
  title: string;
  text: string;
  noReplace?: boolean;
  onAnswer: (a: Taken | null) => void;
}) {
  const { t } = useTranslation("code");
  const ref = useRef<HTMLDialogElement>(null),
    both = useRef<HTMLButtonElement>(null),
    said = useRef(false);
  const say = (a: Taken | null) => {
    if (said.current) return;
    said.current = true;
    onAnswer(a);
  };
  // (Enter keeps both: the answer that loses nothing.)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    both.current?.focus();
  }, []);
  return (
    <dialog
      className="dialog cs-taken"
      ref={ref}
      onClose={() => say(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) say(null);
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.cancelEscTip")} onClick={() => say(null)}>
            <X />
          </button>
        </div>
        <p>{text}</p>
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={() => say(null)}>
            {t("common:actions.cancel")}
          </button>
          {!noReplace && (
            <button type="button" className="btn" title={t("fileTree.taken.replaceTip")} onClick={() => say("replace")}>
              {t("fileTree.taken.replace")}
            </button>
          )}
          <button type="button" className="btn primary" ref={both} onClick={() => say("both")}>
            {t("fileTree.taken.keepBoth")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
