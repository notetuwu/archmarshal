// The phone's chat menu in the top bar: rename the chat, delete it.
import { askConfirm, askText } from "../Ask";
import { useTranslation } from "react-i18next";
import { Pencil, Trash2 } from "lucide-react";

export function ChatMenu({
  chatId,
  title,
  setMenu,
  onRename,
  onDelete,
  onChat,
}: {
  chatId: string;
  title: string;
  setMenu: (on: boolean) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onChat: (id: string | null) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <div className="menu down ph-menu" role="menu">
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        onClick={async () => {
          setMenu(false);
          const next = await askText({
            title: t("phone.renameTitle", { title }),
            label: t("phone.renamePrompt"),
            value: title,
            ok: t("actions.rename"),
          });
          if (next && next.trim()) onRename(chatId, next.trim());
        }}
      >
        <Pencil /> <span className="grow">{t("phone.rename")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        onClick={async () => {
          setMenu(false);
          if (
            await askConfirm({
              ask: t("sidebar.deleteChatConfirm", { title }),
              ok: t("actions.delete"),
              danger: true,
            })
          ) {
            onDelete(chatId);
            onChat(null);
          }
        }}
      >
        <Trash2 /> <span className="grow">{t("sidebar.deleteChatTip")}</span>
      </button>
    </div>
  );
}
