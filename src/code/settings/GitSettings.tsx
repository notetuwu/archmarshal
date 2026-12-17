// Settings → Code editor → Source control: whether the cursor's line says who last changed it (blame, ../ext/blame.ts),
// and which model reviews the changes before a commit (Review changes in Source control, ../GitPanels.tsx). Kept in the
// browser (../git-prefs.ts), saved as they're changed.
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { ModelList } from "../../../shared/types";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { setGitPrefs, useGitPrefs } from "../git-prefs";
import { ModelPick } from "./AiSettings";
import "../css/inlineai.css";

export function GitSettings({ defaultModel }: { defaultModel: string }) {
  const { t } = useTranslation("codeTools");
  const p = useGitPrefs();
  const [models, setModels] = useState<ModelList | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message));
  }, []);
  const id = p.reviewModel || defaultModel;
  const picked = models?.models.find((m) => m.id === id);
  const name = id.slice(id.indexOf("::") + 2);
  const fallback = defaultModel
    ? t("gitSettings.sameAsChat", {
        model:
          models?.models.find((m) => m.id === defaultModel)?.name || defaultModel.slice(defaultModel.indexOf("::") + 2),
      })
    : t("gitSettings.sameAsChatNone");
  return (
    <div className="box ai-set">
      <label className="check">
        <input type="checkbox" checked={p.blame} onChange={(e) => setGitPrefs({ blame: e.target.checked })} />{" "}
        {t("gitSettings.blame")}
      </label>
      <span className="muted small">{t("gitSettings.blameHint")}</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>{t("gitSettings.reviewModel")}</span>
          <ModelPick
            models={models}
            failed={failed}
            value={p.reviewModel}
            onChange={(reviewModel) => setGitPrefs({ reviewModel })}
            none={fallback}
            aria={(model) => (model ? t("gitSettings.modelAria", { model }) : t("gitSettings.modelAriaNone"))}
            about={t("gitSettings.reviewModelTip")}
          />
        </div>
      </div>
      {!id && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("gitSettings.pickModel")}
        </span>
      )}
      {id && models && !picked && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("gitSettings.unavailable", { model: name })}
        </span>
      )}
      {picked?.place === "online" && picked.providerId !== "claude-code" && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("gitSettings.online", { model: picked.name, provider: picked.provider })}
        </span>
      )}
      {picked?.place === "network" && (
        <span className="muted small">
          {t("gitSettings.network", { model: picked.name, machine: picked.provider })}
        </span>
      )}
      {picked?.providerId === "claude-code" && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("gitSettings.claudeCode", { model: picked.name })}
        </span>
      )}
      {picked?.starts && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("gitSettings.notRunning", { model: picked.name })}
        </span>
      )}
      <span className="muted small">{t("gitSettings.privacy")}</span>
    </div>
  );
}
