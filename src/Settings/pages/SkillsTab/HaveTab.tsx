// Settings → Skills, the Installed tab: the skills here, each with its switch, where it came from, and its size.
import { useTranslation } from "react-i18next";
import { Download, Trash2 } from "lucide-react";
import { askConfirm } from "../../../Ask";
import { post } from "../../../api";
import type { SkillRef } from "../../../SkillReader";
import { size, type View } from "./types";

interface Props {
  view: View;
  act: (work: () => Promise<View>) => Promise<boolean>;
  setReading: (s: SkillRef) => void;
  onBrowse: () => void;
}

export function HaveTab({ view, act, setReading, onBrowse }: Props) {
  const { t } = useTranslation("settings");
  return (
    <div className="box">
      <div className="rows">
        {view.skills.map((s) => (
          <div className="src" key={s.id}>
            <b>
              <button
                className="skill-name"
                title={t("skills.readTip", { name: s.name })}
                onClick={() => setReading({ name: s.name, id: s.id })}
              >
                {s.name}
              </button>
              {s.scripts && (
                <span className="chip warn" title={t("skills.scriptsTip")} style={{ marginLeft: 8, fontWeight: 500 }}>
                  {t("skills.scripts")}
                </span>
              )}
            </b>
            <span className="row end">
              <label
                className="check muted"
                title={s.enabled ? t("onTip", { name: s.name }) : t("offTip", { name: s.name })}
              >
                <input
                  type="checkbox"
                  checked={s.enabled}
                  onChange={(e) => act(() => post<View>("/api/skills/enable", { id: s.id, on: e.target.checked }))}
                />{" "}
                {t("on")}
              </label>
              <button
                className="icon-btn"
                title={t("deleteNameTip", { name: s.name })}
                onClick={async () => {
                  if (
                    await askConfirm({
                      ask: t("skills.deleteConfirm", { name: s.name }),
                      ok: t("common:actions.delete"),
                      danger: true,
                    })
                  )
                    act(() => post<View>("/api/skills/remove", { id: s.id }));
                }}
              >
                <Trash2 />
              </button>
            </span>
            <small title={s.description}>{s.description || t("skills.noDescription")}</small>
            <small>
              {[
                s.source ? t("skills.from", { source: s.source }) : s.byChat ? t("skills.byChat") : t("skills.byHand"),
                t("skills.files", { count: s.files }),
                size(s.bytes),
              ].join(" · ")}
            </small>
          </div>
        ))}
        {!view.skills.length && (
          <div className="src">
            <span className="muted">{t("noneYet")}</span>
            <button className="btn small" onClick={onBrowse}>
              <Download /> {t("skills.browse")}
            </button>
          </div>
        )}
      </div>
      {view.skills.length > 0 && <span className="muted small">{t("skills.cost")}</span>}
    </div>
  );
}
