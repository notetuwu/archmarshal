// Settings → Sharing, the links for apps (server/share/applinks.ts): the owner's and the guests', each with Revoke.
import { useTranslation } from "react-i18next";
import { fmtWhen, type SharesState } from "../../../drive/api";

export function AppLinksBox({
  links,
  revoke,
}: {
  links: NonNullable<SharesState["applinks"]>;
  revoke: (id: string) => void;
}) {
  const { t } = useTranslation("share");
  return (
    <>
      <h2>{t("applink.settings")}</h2>
      <p className="muted small">{t("applink.settingsHint")}</p>
      <div className="box">
        <div className="rows">
          {links.map((l) => (
            <div className="src" key={l.id}>
              <b title={l.where}>
                {l.label || t("applink.unnamed")} · {l.name}
              </b>
              <span className="row end">
                <button
                  type="button"
                  className="btn small"
                  title={t("applink.revokeTip")}
                  onClick={() => void revoke(l.id)}
                >
                  {t("applink.revoke")}
                </button>
              </span>
              <small>
                {l.by ? t("applink.byGuest", { email: l.by }) : t("applink.byOwner")} ·{" "}
                {l.role === "edit" ? t("applink.edit") : l.role === "upload" ? t("applink.upload") : t("applink.view")}{" "}
                · {l.where}
                {" · "}
                {l.lastUsed ? t("applink.usedOn", { when: fmtWhen(l.lastUsed) }) : t("applink.neverUsed")}
                {l.problem ? (
                  <>
                    {" "}
                    ·{" "}
                    <span className="warn" title={l.problem}>
                      {t("applink.gone")}
                    </span>
                  </>
                ) : null}
              </small>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
