// The card at the top of Ollama's page: whether it runs (and starting it), the graphics card, its update or install,
// and under it the settings that belong to Ollama itself.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Cpu, Play } from "lucide-react";
import { post } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import { ProgramUpdate } from "../../../ProgramUpdate";
import { OllamaInstall } from "./OllamaInstall";
import type { Ollama } from "./state";

interface Props {
  o: Ollama;
  /** Ollama was updated: the page and the lists are read again. */
  updated: () => void;
  children?: ReactNode;
}

export function OllamaStatus({ o, updated, children }: Props) {
  const { t } = useTranslation("settings");
  const { info, act } = o;
  return (
    <div className="box">
      <div className="src">
        <b>Ollama</b>
        <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
          <span className={`state ${info.running ? "up" : info.installed ? "down" : ""}`}>
            {info.running
              ? info.version
                ? t("ollama.runningVersion", { version: info.version })
                : t("strata.state.running")
              : info.remote
                ? t("status.notAnswering")
                : info.installed
                  ? t("status.notRunning")
                  : t("strata.state.notInstalled")}
          </span>
          {info.installed && !info.running && !info.remote && (
            <button className="btn small" onClick={() => act(() => post("/api/ollama/start", {}))}>
              <Play /> {t("ollama.start")}
            </button>
          )}
        </span>
        <small>
          {info.remote ? (
            t("ollama.remote", { url: info.url })
          ) : info.gpu ? (
            <>
              <Cpu style={{ verticalAlign: "-0.15em" }} /> {info.gpu.name} ·{" "}
              {t("strata.gb", { size: formatNumber(info.gpu.memGb) })}
            </>
          ) : (
            t("ollama.noGpu")
          )}
        </small>
      </div>
      {info.installed && !info.remote && <ProgramUpdate api="/api/ollama" name="Ollama" onDone={updated} />}
      {!info.installed && !info.remote && <OllamaInstall o={o} />}

      {children}
    </div>
  );
}
