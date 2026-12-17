// Who has access, in the sidebar (Details.tsx): the people's avatars, a line saying who, and "Manage access", which
// opens the share dialog. Not for a guest.
import { Share2, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import type { ShareView } from "../api";

/** `people`: the shares reaching the thing (null while they're read). */
export function AccessSection({ people, onManage }: { people: ShareView[] | null; onManage: () => void }) {
  const { t } = useTranslation("drive");
  // Who has access, in one line: only you; one person; a few; or shared through a folder above.
  const shown = people || [];
  const accessLine = !shown.length
    ? t("info.accessOnlyYou")
    : shown.length === 1
      ? t("info.accessOne", { email: shown[0].email })
      : t("info.accessMany", { count: shown.length });
  return (
    <section className="dv-info-sec">
      <h4>{t("info.access")}</h4>
      <div className="dv-access">
        <span className="dv-avatars">
          <span className="avatar dv-me" title={t("info.ownerYou")}>
            <UserRound />
          </span>
          {shown.slice(0, 4).map((s) => (
            <span key={s.id} title={s.email}>
              <Avatar name={s.email} />
            </span>
          ))}
          {shown.length > 4 && <span className="avatar dv-avatars-more">+{shown.length - 4}</span>}
        </span>
        <span className="dv-access-line">{people === null ? "…" : accessLine}</span>
      </div>
      <button type="button" className="btn dv-access-btn" onClick={onManage}>
        <Share2 />
        {t("info.manage")}
      </button>
    </section>
  );
}
