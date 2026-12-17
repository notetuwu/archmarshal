// Ollama when it isn't installed yet: the button that installs it (or the command to run by hand), and how it goes.
import { Trans, useTranslation } from "react-i18next";
import { Download, ExternalLink } from "lucide-react";
import { post } from "../../../api";
import type { Ollama } from "./state";

export function OllamaInstall({ o: { info, act } }: { o: Ollama }) {
  const { t } = useTranslation("settings");
  return (
    <div className="box inset">
      <b>{t("ollama.install")}</b>
      <span className="muted">{t("ollama.installAbout")}</span>
      {info.install.canRun ? (
        <div className="row">
          <button
            className="btn primary small"
            disabled={info.install.phase === "running"}
            onClick={() => act(() => post("/api/ollama/install", {}))}
          >
            <Download /> {info.install.phase === "running" ? t("installing") : t("ollama.install")}
          </button>
          <span className="muted" style={{ fontSize: ".88em" }}>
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
          <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
            ollama.com/download <ExternalLink />
          </a>
        </span>
      )}
    </div>
  );
}
