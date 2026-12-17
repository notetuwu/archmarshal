// The fields of the Google guide where the client's ID and secret are pasted.
import { useTranslation } from "react-i18next";

interface Props {
  id: string;
  setId: (s: string) => void;
  secret: string;
  setSecret: (s: string) => void;
  /** A client is saved already: what's left empty keeps it. */
  saved: boolean;
}

export function ClientFields({ id, setId, secret, setSecret, saved }: Props) {
  const { t } = useTranslation("settings");
  return (
    <>
      <label className="field">
        {t("accounts.client.id")}
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="…apps.googleusercontent.com"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label className="field">
        {t("accounts.client.secret")}
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="GOCSPX-…"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {saved && <span className="muted wz-small">{t("guide.client.keep")}</span>}
    </>
  );
}
