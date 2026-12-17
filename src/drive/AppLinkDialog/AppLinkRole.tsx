// What a link for apps may do, in its dialog (AppLinkDialog.tsx): the owner's view, upload or edit; a guest's acts
// as them, or only looks.
import { useTranslation } from "react-i18next";
import type { ShareRole } from "../../../shared/drive-share";
import { GUEST } from "../guest";

export function AppLinkRole({
  role,
  setRole,
  look,
  setLook,
}: {
  role: ShareRole | "edit";
  setRole: (r: ShareRole | "edit") => void;
  look: boolean;
  setLook: (v: boolean) => void;
}) {
  const { t } = useTranslation("share");
  return GUEST ? (
    <div className="seg" role="group" aria-label={t("applink.role")}>
      <button type="button" className={look ? "" : "on"} title={t("applink.asMeTip")} onClick={() => setLook(false)}>
        {t("applink.asMe")}
      </button>
      <button type="button" className={look ? "on" : ""} title={t("applink.onlyViewTip")} onClick={() => setLook(true)}>
        {t("applink.onlyView")}
      </button>
    </div>
  ) : (
    <div className="seg" role="group" aria-label={t("applink.role")}>
      <button
        type="button"
        className={role === "view" ? "on" : ""}
        title={t("applink.viewTip")}
        onClick={() => setRole("view")}
      >
        {t("applink.view")}
      </button>
      <button
        type="button"
        className={role === "upload" ? "on" : ""}
        title={t("applink.uploadTip")}
        onClick={() => setRole("upload")}
      >
        {t("applink.upload")}
      </button>
      <button
        type="button"
        className={role === "edit" ? "on" : ""}
        title={t("applink.editTip")}
        onClick={() => setRole("edit")}
      >
        {t("applink.edit")}
      </button>
    </div>
  );
}
