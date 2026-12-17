// The toast after a chat's tab was closed: it offers to delete the chat, with its data (its separate copy too), for a
// few seconds (useClosed.ts).
import { useTranslation } from "react-i18next";
import { LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";
import type { useClosed } from "./useClosed";

type Closed = NonNullable<ReturnType<typeof useClosed>["closed"]>;

export function ClosedToast({
  closed,
  onDelete,
  onKeep,
}: {
  closed: Closed;
  onDelete: () => void;
  onKeep: () => void;
}) {
  const { t } = useTranslation("projects");
  return (
    <div className="toasts">
      <div className={`toast${closed.error ? " warn" : ""}`}>
        {closed.error ? (
          <>
            <TriangleAlert />
            <span>{t("closed.error", { error: closed.error })}</span>
          </>
        ) : (
          <span>
            {closed.copy
              ? t("closed.questionCopy", { title: closed.title })
              : t("closed.question", { title: closed.title })}
          </span>
        )}
        {!closed.error && (
          <button
            type="button"
            className="btn small"
            disabled={closed.deleting}
            title={closed.copy ? t("closed.deleteCopyTip") : t("closed.deleteTip")}
            onClick={onDelete}
          >
            {closed.deleting ? <LoaderCircle className="spin" /> : <Trash2 />} {t("common:actions.delete")}
          </button>
        )}
        <button type="button" className="icon-btn" title={t("closed.keepTip")} onClick={onKeep}>
          <X />
        </button>
      </div>
    </div>
  );
}
