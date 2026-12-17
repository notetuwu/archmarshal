// The island's menu of every chat that has news: a click shows that chat; the last line dismisses them all. Both
// islands (a chat's news, and the conversation out of sight) open the same one.
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ICON, TONE, sentence, wordsOf, type Notice } from "./notices";

interface Props {
  list: Notice[];
  names: (chatId: string) => { title: string; project: string };
  go: (chatId: string) => void;
  onDismissAll: () => void;
}

export function NoticeMenu({ list, names, go, onDismissAll }: Props) {
  const { t } = useTranslation("common");
  return (
    <div className="menu down ci-menu" role="menu">
      <div className="menu-head">
        <span>{t("island.menuTitle")}</span>
      </div>
      {list.map((n) => {
        const w = names(n.chatId),
          I = ICON[n.kind];
        return (
          <button
            key={n.chatId}
            type="button"
            role="menuitem"
            className={`menu-item ci-item ${TONE[n.kind]}`}
            title={`${t("island.showTip", { chat: w.title })}${n.detail ? `\n${sentence(n)}` : ""}`}
            onClick={() => go(n.chatId)}
          >
            <I />
            <span className="grow">
              <b>{w.title}</b> · {wordsOf(n).words}
              {w.project && <small>{w.project}</small>}
            </span>
          </button>
        );
      })}
      <button type="button" role="menuitem" className="menu-item foot" onClick={onDismissAll}>
        <X />
        <span className="grow">{t("island.dismissAll")}</span>
      </button>
    </div>
  );
}
