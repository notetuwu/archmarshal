// The links for apps there are, in their dialog (AppLinkDialog.tsx): the owner's to this folder, or all of a
// guest's, each with what it may do, when it was made and last used, and Revoke.
import { useTranslation } from "react-i18next";
import { fmtWhen, type AppLinkView } from "../api";
import { GUEST } from "../guest";

export function AppLinkList({ links, onRevoke }: { links: AppLinkView[]; onRevoke: (id: string) => void }) {
  const { t } = useTranslation("share");
  return (
    <div className="dv-links">
      <p className="small">{GUEST ? t("applink.yours") : t("applink.here")}</p>
      {links.map((l) => (
        <div className="dv-link" key={l.id}>
          <span className="dv-link-text">
            <b>
              {l.label || t("applink.unnamed")}
              {GUEST && l.name ? ` · ${l.name}` : ""}
              {GUEST && l.role === "view" ? ` · ${t("applink.onlyView")}` : ""}
              {!GUEST
                ? ` · ${l.role === "edit" ? t("applink.edit") : l.role === "upload" ? t("applink.upload") : t("applink.view")}`
                : ""}
            </b>
            <code>
              {t("applink.madeOn", { when: fmtWhen(l.created) })} ·{" "}
              {l.lastUsed ? t("applink.usedOn", { when: fmtWhen(l.lastUsed) }) : t("applink.neverUsed")}
            </code>
          </span>
          <button type="button" className="btn small" title={t("applink.revokeTip")} onClick={() => onRevoke(l.id)}>
            {t("applink.revoke")}
          </button>
        </div>
      ))}
    </div>
  );
}
