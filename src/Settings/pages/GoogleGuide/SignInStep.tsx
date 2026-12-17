// The Google guide's last step: the accounts connected, what to ask Google for (Drive, Cloud), and signing in.
import { useTranslation } from "react-i18next";
import { Check, KeyRound, TriangleAlert } from "lucide-react";
import type { GoogleStatus } from "../../../../shared/types";
import type { Say } from "./bits";

interface Props {
  s: GoogleStatus;
  brand: string;
  T: Say;
  /** An account was added (or got Drive) since the guide opened. */
  connected: boolean;
  drive: boolean;
  setDrive: (on: boolean) => void;
  cloud: boolean;
  setCloud: (on: boolean) => void;
  signIn: () => void;
}

export function SignInStep({ s, brand, T, connected, drive, setDrive, cloud, setCloud, signIn }: Props) {
  const { t } = useTranslation("settings");
  return (
    <>
      {connected && (
        <p className="wz-done">
          <Check /> <b>{t("guide.signin.connected")}</b>
        </p>
      )}
      {s.accounts.length > 0 && (
        <div className="wz-accounts">
          {s.accounts.map((a) => (
            <span key={a.email}>
              <b>{a.email}</b>{" "}
              {a.expired
                ? t("guide.signin.expired")
                : a.drive
                  ? a.cloud
                    ? t("guide.signin.withDriveCloud")
                    : t("guide.signin.withDrive")
                  : a.cloud
                    ? t("guide.signin.withCloud")
                    : t("guide.signin.withoutDrive")}
            </span>
          ))}
        </div>
      )}
      <p>{T("guide.signin.steps")}</p>
      <label className="check">
        <input type="checkbox" checked={drive} onChange={(e) => setDrive(e.target.checked)} />
        <span>
          {t("guide.signin.drive")} <span className="muted">{t("guide.signin.driveHint", { brand })}</span>
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={cloud} onChange={(e) => setCloud(e.target.checked)} />
        <span>
          {t("guide.signin.cloud")} <span className="muted">{t("guide.signin.cloudHint")}</span>
        </span>
      </label>
      <span className="muted wz-small">{t("guide.signin.mail", { brand })}</span>
      <div className="row">
        <button type="button" className="btn primary" disabled={!s.clientId} onClick={signIn}>
          <KeyRound /> {s.signingIn ? t("guide.signin.again") : t("guide.signin.button")}
        </button>
        {s.signingIn && (
          <span className="muted">
            <span className="sx-spin" /> {t("accounts.waiting")}
          </span>
        )}
        {!s.clientId && <span className="muted">{t("guide.signin.noClient")}</span>}
      </div>
      {s.signInError && (
        <span className="warn">
          <TriangleAlert /> {s.signInError}
        </span>
      )}
      <span className="muted wz-small">{t("guide.signin.blocked")}</span>
    </>
  );
}
