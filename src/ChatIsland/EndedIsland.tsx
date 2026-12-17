// The island for a while after a conversation (voice/Talk.tsx) ended, saying how, when no chat has news.
import { AudioLines, X } from "lucide-react";
import { useTranslation } from "react-i18next";

/** How a conversation ended, for a while, when no chat has news. */
export function EndedIsland({ live, text, onSeen }: { live: React.ReactNode; text: string; onSeen: () => void }) {
  const { t } = useTranslation("common");
  return (
    <div className="ci-wrap">
      {live}
      <div className="island chat-island talk-island ended" role="status">
        <span className="island-main">
          <span className="island-icon">
            <AudioLines />
          </span>
          <span className="island-text">
            <b>{t("island.ended")}</b>
            <small>{text}</small>
          </span>
        </span>
        <button type="button" className="ci-x" title={t("actions.dismiss")} onClick={onSeen}>
          <X />
        </button>
      </div>
    </div>
  );
}
