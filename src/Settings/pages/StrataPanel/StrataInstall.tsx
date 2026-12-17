// Strata on its page when it isn't installed yet: what it is, the button that installs it (or the command to run
// by hand), and how the install goes.
import { Trans, useTranslation } from "react-i18next";
import { Download, ExternalLink } from "lucide-react";
import { post } from "../../../api";
import type { Strata } from "./state";

export function StrataInstall({ s }: { s: Strata }) {
  const { t } = useTranslation("settings");
  const { info, act } = s;
  return (
    <div className="strata-install">
      <span className="muted">{t("strata.install.about")}</span>
      {info.install.canRun ? (
        <div className="row">
          <button
            className="btn primary small"
            disabled={info.install.phase === "running"}
            onClick={() => act(() => post("/api/strata/install", {}))}
          >
            <Download /> {info.install.phase === "running" ? t("installing") : t("strata.install.title")}
          </button>
          <span className="muted small">
            <Trans
              t={t}
              i18nKey="strata.install.runs"
              values={{ command: info.install.command }}
              components={{ code: <code /> }}
            />
          </span>
        </div>
      ) : (
        <span>
          <Trans
            t={t}
            i18nKey="strata.install.manual"
            values={{ command: info.install.command }}
            components={{ code: <code /> }}
          />
        </span>
      )}
      {info.install.phase === "running" && (
        <pre className="log">{info.install.log.slice(-6).join("\n") || t("starting")}</pre>
      )}
      {info.install.phase === "error" && (
        <span className="warn">
          {info.install.error}{" "}
          <a href="https://github.com/Niko1221/Strata/releases/latest" target="_blank" rel="noreferrer">
            {t("strata.install.releases")} <ExternalLink />
          </a>
        </span>
      )}
    </div>
  );
}
