// One Google account of Settings → Accounts: whether it's connected, Drive and Cloud on it, removing it, and the
// signature its mail is sent with.
import { useTranslation } from "react-i18next";
import { Mail, Trash2 } from "lucide-react";
import type { GoogleStatus } from "../../../../shared/types";
import { post, put } from "../../../api";
import type { Run } from "./GoogleAccounts";

interface Props {
  g: GoogleStatus;
  a: GoogleStatus["accounts"][number];
  /** An app in the list would use Google Drive. */
  wantsDrive: boolean;
  run: Run;
  setGuide: (at: string) => void;
}

export function AccountRow({ g, a, wantsDrive, run, setGuide }: Props) {
  const { t } = useTranslation("settings");
  return (
    <div className="src" key={a.email}>
      <b>
        <Mail style={{ verticalAlign: "-0.15em" }} /> {a.email}
      </b>
      <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
        <span className={`state ${a.expired || a.readOnly ? "down" : "up"}`}>
          {a.expired
            ? t("accounts.state.expired")
            : a.readOnly
              ? t("accounts.state.readOnly")
              : t("accounts.state.connected")}
        </span>
        {(a.expired || a.readOnly || (wantsDrive && !a.drive)) && (
          <button className="btn small" disabled={!g.clientId} onClick={() => setGuide("signin")}>
            {t("accounts.signInAgain")}
          </button>
        )}
        <button
          className="icon-btn"
          title={t("removeNameTip", { name: a.email })}
          onClick={() => run(() => post<GoogleStatus>("/api/google/gmail/signout", { email: a.email }))}
        >
          <Trash2 />
        </button>
      </span>
      <small>
        {a.expired ? t("accounts.expiredHint") : a.readOnly ? t("accounts.readOnlyHint") : t("accounts.fullHint")}
        {a.drive ? (
          g.driveEmail === a.email ? (
            ` · ${t("accounts.driveUsed")}`
          ) : (
            <>
              {" "}
              · {t("accounts.hasDrive")}{" "}
              <button
                className="link-btn"
                onClick={() => run(() => put<GoogleStatus>("/api/google/drive-account", { email: a.email }))}
              >
                {t("accounts.useDrive")}
              </button>
            </>
          )
        ) : !a.readOnly && !a.expired ? (
          ` · ${t("accounts.noDrive")}`
        ) : (
          ""
        )}
        {a.cloud ? (g.cloudEmail === a.email ? ` · ${t("accounts.cloudUsed")}` : ` · ${t("accounts.hasCloud")}`) : ""}
      </small>
      {!a.readOnly && !a.expired && (
        <details className="fold" style={{ gridColumn: "1 / -1" }}>
          <summary>{g.signatures[a.email] ? t("accounts.signature") : t("accounts.addSignature")}</summary>
          <textarea
            rows={3}
            defaultValue={g.signatures[a.email] || ""}
            placeholder={t("accounts.signaturePlaceholder")}
            onBlur={(e) => {
              const text = e.target.value.trim();
              if (text !== (g.signatures[a.email] || ""))
                run(async () => {
                  await put("/api/settings", { mail: { signatures: { [a.email]: text } } });
                }, t("accounts.signatureSaved"));
            }}
          />
        </details>
      )}
    </div>
  );
}
