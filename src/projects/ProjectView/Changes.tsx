// What a chat changed in its separate copy, in a dialog: every file as a card, like an edit's in the chat; and the
// ways to bring it into the project or throw it away.
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Files, Trash2, X } from "lucide-react";
import { filesOf, type Diff } from "./diff";

/** What a chat changed in its separate copy: every file as a card, like an edit's in the chat; and what to do with it. */
export function Changes({
  title,
  diff,
  busy,
  onBring,
  onDiscard,
  onClose,
}: {
  title: string;
  diff: Diff;
  busy: boolean;
  onBring: () => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const { t, i18n: lang } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const files = useMemo(() => filesOf(diff.patch || ""), [diff.patch, lang.language]); // eslint-disable-line react-hooks/exhaustive-deps
  const added = diff.files.reduce((n, f) => n + f.added, 0),
    removed = diff.files.reduce((n, f) => n + f.removed, 0);
  return (
    <dialog
      ref={dialog}
      className="dialog wide pj-changes"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{t("changes.title", { title })}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="pj-changes-sum">
          {t("changes.files", { count: diff.files.length })}{" "}
          <span className="steps-delta">
            <b className="add">+{added}</b>
            <b className="del">−{removed}</b>
          </span>{" "}
          · {t("changes.notMerged")}
        </div>
        <div className="pj-changes-list">
          {diff.files.map((f) => {
            const rows = files.find((x) => x.path === f.path)?.rows || [];
            return (
              <div key={f.path} className="steps-card steps-diff">
                <div className="steps-card-head">
                  <Files />
                  <span className="steps-card-name">{f.path}</span>
                  <span className="pj-git" data-git={f.git}>
                    {f.git === "A" ? t("changes.added") : f.git === "D" ? t("changes.deleted") : t("changes.modified")}
                  </span>
                  <span className="steps-delta">
                    {!!f.added && <b className="add">+{f.added}</b>}
                    {!!f.removed && <b className="del">−{f.removed}</b>}
                  </span>
                </div>
                {rows.length > 0 && (
                  <div className="steps-diff-in">
                    <div className="steps-hunk nums">
                      {rows.slice(0, 600).map((r, i) =>
                        r.kind === "skip" ? (
                          <div key={i} className="steps-dl skip">
                            <span className="steps-no" />
                            <span className="steps-sign" />
                            <span>{r.text}</span>
                          </div>
                        ) : (
                          <div key={i} className={`steps-dl ${r.kind}`}>
                            <span className="steps-no">{r.no}</span>
                            <span className="steps-sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</span>
                            <code>{r.text || " "}</code>
                          </div>
                        ),
                      )}
                      {rows.length > 600 && (
                        <div className="steps-dl skip">
                          <span className="steps-no" />
                          <span className="steps-sign" />
                          <span>{t("changes.moreLines", { count: rows.length - 600 })}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="dialog-foot">
          <button
            type="button"
            className="btn pj-discard"
            disabled={busy}
            title={t("changes.discardTip")}
            onClick={onDiscard}
          >
            <Trash2 /> {t("changes.discard")}
          </button>
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.close")}
          </button>
          <button type="button" className="btn primary" disabled={busy} title={t("apart.mergeTip")} onClick={onBring}>
            {t("apart.merge")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
