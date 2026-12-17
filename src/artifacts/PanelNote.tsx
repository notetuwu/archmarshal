// What the artifact panel says when a link of the preview led nowhere (with a way to show the page again).
import { useTranslation } from "react-i18next";
import { RefreshCw, X } from "lucide-react";

export function PanelNote({
  note,
  again,
  dismiss,
}: {
  note: { text: string; again?: boolean };
  again: () => void;
  dismiss: () => void;
}) {
  const { t } = useTranslation("chat");
  return (
    <div className="art-note" role="status">
      <span>{note.text}</span>
      {note.again && (
        <button type="button" className="icon-btn" title={t("art.preview.reloadTip")} onClick={again}>
          <RefreshCw />
        </button>
      )}
      <button type="button" className="icon-btn" title={t("common:actions.dismiss")} onClick={dismiss}>
        <X />
      </button>
    </div>
  );
}
