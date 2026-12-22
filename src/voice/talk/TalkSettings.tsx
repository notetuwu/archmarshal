// Settings → Conversation mode: the model that talks, listening all the time or push to talk, how long a pause sends
// what was said, tidying, thinking, how much it keeps in mind, and the manner (MannerSettings.tsx).
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelList } from "../../../shared/types";
import { api } from "../../api";
import { ModelPick } from "../../code/settings/ModelPick";
import { MannerSettings } from "./MannerSettings";
import { KEEPS, REPLIES, setTalkPrefs, useTalkPrefs, WAITS } from "./prefs";

/** Settings → Conversation mode. */
export function TalkSettings({ onNote }: { onNote: (note: string) => void }) {
  const { t } = useTranslation("voice");
  const p = useTalkPrefs();
  const [models, setModels] = useState<ModelList | null>(null),
    [failed, setFailed] = useState("");
  useEffect(() => {
    api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message));
  }, []);
  const picked = models?.models.find((m) => m.id === p.model);
  return (
    <>
      <p className="lead">{t("talkSettings.lead")}</p>
      <div className="box ai-set">
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{t("talkSettings.model")}</span>
            <ModelPick
              models={models}
              failed={failed}
              value={p.model}
              onChange={(model) => {
                setTalkPrefs({ model });
                onNote(t("common:actions.saved"));
              }}
              none={t("talkSettings.modelNone")}
              aria={(model) => (model ? t("talkSettings.modelAria", { model }) : t("talkSettings.modelAriaNone"))}
              about={t("talkSettings.modelAbout")}
            />
          </div>
        </div>
        {p.model && models && !picked && (
          <span className="ai-set-warn">
            <TriangleAlert />
            {t("talkSettings.modelGone")}
          </span>
        )}
        {picked?.starts && (
          <span className="ai-set-warn">
            <TriangleAlert />
            {t("talkSettings.modelStarts", { model: picked.name })}
          </span>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={p.always}
            onChange={(e) => {
              setTalkPrefs({ always: e.target.checked });
              onNote(t("common:actions.saved"));
            }}
          />{" "}
          {t("talkSettings.always")}
        </label>
        <span className="muted small">{t("talkSettings.alwaysHint")}</span>
        {p.always && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={p.deaf}
                onChange={(e) => {
                  setTalkPrefs({ deaf: e.target.checked });
                  onNote(t("common:actions.saved"));
                }}
              />{" "}
              {t("talkSettings.deaf")}
            </label>
            <span className="muted small">{t("talkSettings.deafHint")}</span>
          </>
        )}
        {p.always && (
          <div className="ai-set-rows">
            <div className="ai-set-row">
              <span>{t("talkSettings.wait")}</span>
              <div className="seg" role="group" aria-label={t("talkSettings.wait")}>
                {WAITS.map(([w, n, about]) => (
                  <button
                    type="button"
                    key={w}
                    className={p.wait === w ? "on" : ""}
                    aria-pressed={p.wait === w}
                    title={t(about)}
                    onClick={() => {
                      setTalkPrefs({ wait: w });
                      onNote(t("common:actions.saved"));
                    }}
                  >
                    {t(n)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        {p.always && (
          <span className="muted small">
            {t(WAITS.find((w) => w[0] === p.wait)?.[2] || "talkSettings.waitOptions.normalHint")}
          </span>
        )}
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{t("talkSettings.replies")}</span>
            <div className="seg" role="group" aria-label={t("talkSettings.replies")}>
              {REPLIES.map(([r, n, about]) => (
                <button
                  type="button"
                  key={r}
                  className={p.replies === r ? "on" : ""}
                  aria-pressed={p.replies === r}
                  title={t(about)}
                  onClick={() => {
                    setTalkPrefs({ replies: r });
                    onNote(t("common:actions.saved"));
                  }}
                >
                  {t(n)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <span className="muted small">{t(REPLIES.find((r) => r[0] === p.replies)![2])}</span>
        <label className="check">
          <input
            type="checkbox"
            checked={p.tidy}
            onChange={(e) => {
              setTalkPrefs({ tidy: e.target.checked });
              onNote(t("common:actions.saved"));
            }}
          />{" "}
          {t("talkSettings.tidy")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={p.think}
            onChange={(e) => {
              setTalkPrefs({ think: e.target.checked });
              onNote(t("common:actions.saved"));
            }}
          />{" "}
          {t("talkSettings.think")}
        </label>
        <span className="muted small">{t("talkSettings.thinkHint")}</span>
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{t("talkSettings.keeps")}</span>
            <div className="seg" role="group" aria-label={t("talkSettings.keeps")}>
              {KEEPS.map((k) => (
                <button
                  type="button"
                  key={k}
                  className={p.keeps === k ? "on" : ""}
                  aria-pressed={p.keeps === k}
                  onClick={() => {
                    setTalkPrefs({ keeps: k });
                    onNote(t("common:actions.saved"));
                  }}
                >
                  {k ? t("talkSettings.keepsSize", { size: k }) : t("talkSettings.keepsAll")}
                </button>
              ))}
            </div>
          </div>
        </div>
        <span className="muted small">{t("talkSettings.keepsHint")}</span>
      </div>
      <h2>{t("manner.heading")}</h2>
      <MannerSettings onNote={onNote} />
    </>
  );
}
