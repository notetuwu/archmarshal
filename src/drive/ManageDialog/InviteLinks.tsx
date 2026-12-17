// The invite links the share dialog made and couldn't mail, each with Copy.
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";

export function InviteLinks({ links }: { links: { email: string; link: string }[] }) {
  const { t } = useTranslation("share");
  const [copied, setCopied] = useState("");
  const copy = (link: string) => {
    void navigator.clipboard?.writeText(link).then(
      () => {
        setCopied(link);
        setTimeout(() => setCopied(""), 1500);
      },
      () => {
        /* not allowed */
      },
    );
  };
  return (
    <div className="dv-links">
      <p className="small">{t("dialog.link")}</p>
      {links.map((l) => (
        <div className="dv-link" key={l.link}>
          <Avatar name={l.email} />
          <span className="dv-link-text">
            <b>{l.email}</b>
            <code>{l.link}</code>
          </span>
          <button type="button" className="btn small" onClick={() => copy(l.link)}>
            {copied === l.link ? <Check /> : <Copy />}
            {copied === l.link ? t("manage.copied") : t("common:actions.copy")}
          </button>
        </div>
      ))}
    </div>
  );
}
