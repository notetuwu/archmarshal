// Under Strata's heading in the model menu: what Strata is doing, a download's progress, and the buttons that
// start, restart, stop, pause or cancel it.
import { Pause, Play, RotateCw, Square, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelInfo } from "../../shared/types";
import type { StrataNow } from "../StrataStart";
import { downloadLine, share, stateWords } from "../strataWords";
import type { Ask } from "./MenuAsk";

interface Props {
  strata: StrataNow;
  /** The chat's model when it's one of Strata's that isn't running: Play starts that one. */
  chats: ModelInfo | null;
  start: (m: ModelInfo, force: boolean) => void;
  act: (path: string, body?: object) => void;
  setAsk: (ask: Ask) => void;
}

/** Under Strata's heading: what it's doing, a download's progress, and the buttons for it. */
export function StrataHead({ strata, chats, start, act, setAsk }: Props) {
  const { t } = useTranslation("chat");
  const said = stateWords(strata),
    d = strata.download,
    s = strata.state,
    can = strata.managed;
  const job = strata.job;
  return (
    <div className="menu-strata">
      <span className={`state ${said.tone}`} title={strata.error || strata.line || undefined}>
        {said.text}
      </span>
      {can && (
        <span className="menu-strata-acts">
          {(s === "off" || s === "failed") && strata.installed && (chats || strata.last) && (
            <button
              type="button"
              className="icon-btn"
              title={
                chats ? t("models.strataStart", { model: chats.name }) : t("models.strataStart", { model: strata.last })
              }
              onClick={() => (chats ? start(chats, false) : act("/api/strata/start"))}
            >
              <Play />
            </button>
          )}
          {s === "running" && (
            <>
              <button
                type="button"
                className="icon-btn"
                title={t("models.strataRestart", { model: strata.model })}
                onClick={() => (strata.busy ? setAsk({ kind: "restart" }) : act("/api/strata/restart"))}
              >
                <RotateCw />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t("models.strataStop", { model: strata.model })}
                onClick={() => (strata.busy ? setAsk({ kind: "stop" }) : act("/api/strata/stop"))}
              >
                <Square />
              </button>
            </>
          )}
          {s === "downloading" && (
            <button
              type="button"
              className="icon-btn"
              title={t("models.pause")}
              onClick={() => act("/api/strata/pause")}
            >
              <Pause />
            </button>
          )}
          {s === "paused" && job && (
            <button
              type="button"
              className="icon-btn"
              title={t("models.resume")}
              onClick={() => act("/api/strata/run", { family: job.family, model: job.model })}
            >
              <Play />
            </button>
          )}
          {(s === "downloading" || s === "paused" || s === "starting") && (
            <button
              type="button"
              className="icon-btn"
              title={s === "starting" ? t("models.strataCancel") : t("models.cancelDownload")}
              onClick={() => act("/api/strata/stop")}
            >
              <X />
            </button>
          )}
        </span>
      )}
      {d && (
        <>
          <i className="menu-strata-bar">
            <em style={{ width: `${share(d)}%` }} className={d.paused ? "paused" : ""} />
          </i>
          <small className="menu-strata-line">{downloadLine(d)}</small>
        </>
      )}
    </div>
  );
}
