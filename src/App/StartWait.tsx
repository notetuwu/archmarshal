// While what shows first is looked up: "Opening…" in its place; and the line saying why it isn't there after all.
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";
import type { AppInfo } from "../../shared/types";
import { goneNote, type Opening } from "../start";

export function StartWait({
  waiting,
  startNote,
  apps,
}: {
  waiting: Opening | null;
  startNote: Opening | null;
  apps: AppInfo[];
}) {
  const { t } = useTranslation("common");
  return (
    <>
      {waiting && (
        <div className="empty frame-wait">
          <LoaderCircle className="spin" />{" "}
          {waiting.view.kind === "chat"
            ? t("app.openingChat")
            : ((name) => (name ? t("app.openingApp", { name }) : t("app.openingAnApp")))(
                apps.find(
                  (a) =>
                    a.id ===
                    (waiting.view.kind === "app" ? waiting.view.id : waiting.view.kind === "drive" ? "drive" : "mail"),
                )?.name,
              )}
        </div>
      )}
      {startNote && (
        <div className="toasts">
          <div className="toast">
            <span>{goneNote(startNote.view, startNote.from)}</span>
          </div>
        </div>
      )}
    </>
  );
}
