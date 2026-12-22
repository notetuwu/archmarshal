// Settings' default model: the one a new chat starts with, or the one used last. It stands at the top of Local models,
// Online models and Chat, as it can be any of them.
import { useTranslation } from "react-i18next";
import type { ModelList } from "../../shared/types";
import { ModelPick } from "../code/settings/ModelPick";
import type { AiDraft, Change } from "./useAiSaving";

export function DefaultModel({ ai, change, models }: { ai: AiDraft; change: Change; models: ModelList }) {
  const { t } = useTranslation("settings");
  const gone = !!ai.defaultModel && !models.models.some((m) => m.id === ai.defaultModel);
  return (
    <div className="box">
      <div className="set-row">
        <span>{t("defaultModel.name")}</span>
        <ModelPick
          models={models}
          failed=""
          value={ai.defaultModel}
          onChange={(defaultModel) => change({ defaultModel })}
          none={t("defaultModel.last")}
          aria={(model) => t("defaultModel.aria", { model })}
          about={t("defaultModel.tip")}
        />
      </div>
      <span className="muted">
        {gone ? t("defaultModel.gone") : ai.defaultModel ? t("defaultModel.hint") : t("defaultModel.lastHint")}
      </span>
    </div>
  );
}
