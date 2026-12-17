// Settings' page for other servers on this computer: whether to look for them, and the ones found.
import { useTranslation } from "react-i18next";
import type { Source } from "../../shared/types";
import { formatList } from "../i18n/format";
import { otherLocal } from "./LocalLinks";
import { Status } from "./Status";
import type { AiDraft, Change } from "./useAiSaving";

export function OtherLocal({ sources, ai, change }: { sources: Source[]; ai: AiDraft; change: Change }) {
  const { t } = useTranslation("settings");
  const found = otherLocal(sources);
  return (
    <>
      <p className="lead">{t("local.other.lead")}</p>
      <div className="box">
        <label className="check">
          <input type="checkbox" checked={ai.findLocal} onChange={(e) => change({ findLocal: e.target.checked })} />{" "}
          {t("local.other.look")}
        </label>
        {ai.findLocal && (
          <div className="rows">
            {found
              .filter((s) => s.note !== "not running")
              .map((s) => (
                <div className="src" key={s.id}>
                  <b>{s.name}</b>
                  <Status s={s} />
                  <small>{s.url.replace(/\/v1$/, "")}</small>
                </div>
              ))}
            {!found.some((s) => s.note !== "not running") && (
              <div className="src">
                <span className="muted">{t("local.other.none")}</span>
              </div>
            )}
          </div>
        )}
        {ai.findLocal && found.some((s) => s.note === "not running") && (
          <span className="muted small">
            {t("local.other.notRunning", {
              names: formatList(found.filter((s) => s.note === "not running").map((s) => s.name)),
            })}
          </span>
        )}
      </div>
    </>
  );
}
