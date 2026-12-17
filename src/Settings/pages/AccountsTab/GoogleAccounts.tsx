// Settings → Accounts, the Google accounts: what the apps were granted that no account has, the accounts connected,
// connecting another, and whether models over the internet may read mail.
import { useTranslation } from "react-i18next";
import { KeyRound, Plus, TriangleAlert } from "lucide-react";
import type { AppInfo, GoogleStatus } from "../../../../shared/types";
import { put } from "../../../api";
import { formatList } from "../../../i18n/format";
import { AccountRow } from "./AccountRow";

/** Runs a change: the note cleared, the status taken (or read again), then `done` said. */
export type Run = (work: () => Promise<GoogleStatus | void>, done?: string) => Promise<void>;

interface Props {
  g: GoogleStatus;
  apps: AppInfo[];
  /** An app in the list would use Google Drive. */
  wantsDrive: boolean;
  run: Run;
  setGuide: (at: string) => void;
}

export function GoogleAccounts({ g, apps, wantsDrive, run, setGuide }: Props) {
  const { t } = useTranslation("settings");
  /** The apps that would use Google Drive and were granted it. */
  const driveApps = apps
    .filter((a) => a.enabled && (a.wants || []).includes("drive") && a.grants.drive)
    .map((a) => a.name);
  /** The same for reading the account's Google Cloud projects (a Gemini key's exact limits). */
  const cloudApps = apps
    .filter((a) => a.enabled && (a.wants || []).includes("cloud") && a.grants.cloud)
    .map((a) => a.name);
  /** What the apps were granted that no connected account has. */
  const missingDrive = driveApps.length > 0 && !g.driveEmail,
    missingCloud = cloudApps.length > 0 && !g.cloudEmail;
  const missing = [...(missingDrive ? driveApps : []), ...(missingCloud ? cloudApps : [])].filter(
    (x, n, all) => all.indexOf(x) === n,
  );
  return (
    <>
      <h2>{t("accounts.title")}</h2>
      <div className="box">
        {missing.length > 0 && g.accounts.length > 0 && (
          <div className="wz-warn" role="note">
            <TriangleAlert />
            <span>
              <b>{t("accounts.missing.title")}</b>{" "}
              {missingDrive && missingCloud
                ? t("accounts.missing.both", { apps: formatList(missing) })
                : missingDrive
                  ? t("accounts.missing.drive", { apps: formatList(missing) })
                  : t("accounts.missing.cloud", { apps: formatList(missing) })}{" "}
              {t("accounts.missing.tick")}
              <span className="row" style={{ marginTop: 8 }}>
                <button className="btn primary small" onClick={() => setGuide("signin")}>
                  <KeyRound /> {t("accounts.signInAgain")}
                </button>
              </span>
            </span>
          </div>
        )}
        <div className="rows">
          {g.accounts.map((a) => (
            <AccountRow key={a.email} g={g} a={a} wantsDrive={wantsDrive} run={run} setGuide={setGuide} />
          ))}
          {!g.accounts.length && (
            <div className="src">
              <span className="muted">{t("accounts.none")}</span>
            </div>
          )}
        </div>
        <div className="row">
          <button className="btn primary small" onClick={() => setGuide(g.clientId ? "signin" : "")}>
            <Plus /> {g.signingIn ? t("accounts.waiting") : t("accounts.connect")}
          </button>
          {!g.clientId && (
            <span className="muted" style={{ fontSize: ".9em" }}>
              {t("accounts.connectHint")}
            </span>
          )}
          {g.signInError && (
            <span className="warn" style={{ fontSize: ".9em" }}>
              <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {g.signInError}
            </span>
          )}
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={g.mailToCloud}
            onChange={(e) =>
              run(async () => {
                await put("/api/settings", { mail: { cloud: e.target.checked } });
              })
            }
          />
          <span>
            {t("accounts.mailToCloud")} <span className="muted">{t("accounts.mailToCloudHint")}</span>
          </span>
        </label>
        <span className="muted small">{t("accounts.mailToNetwork")}</span>
        <details className="fold">
          <summary>{t("accounts.usedFor")}</summary>
          <span className="muted">{t("accounts.usedForText")}</span>
        </details>
      </div>
    </>
  );
}
