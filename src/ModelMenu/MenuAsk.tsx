// The model menu's question before it cuts Strata off from somebody it's answering: switching to another model,
// stopping or restarting the one that runs.
import { useTranslation } from "react-i18next";
import type { ModelInfo } from "../../shared/types";

/** What needs asking first: a model picked in place of the running one, or a stop or restart from Strata's heading. */
export type Ask = { kind: "switch"; m: ModelInfo } | { kind: "stop" | "restart" };

interface Props {
  ask: Ask;
  onCancel: () => void;
  start: (m: ModelInfo, force: boolean) => void;
  act: (path: string) => void;
}

export function MenuAsk({ ask, onCancel, start, act }: Props) {
  const { t } = useTranslation("chat");
  return (
    <div className="menu-ask" role="alertdialog">
      <span>
        {ask.kind === "switch"
          ? t("models.busyConfirm")
          : ask.kind === "stop"
            ? t("models.strataStopConfirm")
            : t("models.strataRestartConfirm")}
      </span>
      <span className="row">
        <button type="button" className="btn small" onClick={onCancel}>
          {t("common:actions.cancel")}
        </button>
        {ask.kind === "switch" ? (
          <button
            type="button"
            className="btn small primary"
            title={t("models.switchTip", { model: ask.m.name })}
            onClick={() => start(ask.m, true)}
          >
            {t("models.switch")}
          </button>
        ) : (
          <button
            type="button"
            className="btn small primary"
            onClick={() => act(ask.kind === "stop" ? "/api/strata/stop" : "/api/strata/restart")}
          >
            {ask.kind === "stop" ? t("models.stop") : t("models.restart")}
          </button>
        )}
      </span>
    </div>
  );
}
