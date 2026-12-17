// The skills a GitHub repository offers, each to read or install with a click.
import { useTranslation } from "react-i18next";
import { Download, LoaderCircle } from "lucide-react";
import type { SkillRef } from "../../../SkillReader";
import { size, type Offered } from "./types";

interface Props {
  offered: Offered[] | "loading" | null;
  source: string;
  /** The skill being got (its path in the repository). */
  getting: string;
  install: (s: Offered) => void;
  setReading: (s: SkillRef) => void;
}

export function OfferedList({ offered, source, getting, install, setReading }: Props) {
  const { t } = useTranslation("settings");
  return (
    <div className="rows">
      {offered === "loading" && (
        <div className="src">
          <span className="muted">
            <LoaderCircle className="spin" /> {t("skills.repo.loading", { source })}
          </span>
        </div>
      )}
      {Array.isArray(offered) &&
        offered.map((s) => (
          <div className="src" key={s.path || s.id}>
            <b>
              <button
                className="skill-name"
                title={t("skills.readTip", { name: s.name })}
                onClick={() => setReading({ name: s.name, source: s.source, path: s.path })}
              >
                {s.name}
              </button>
              {s.scripts && (
                <span className="chip warn" title={t("skills.scriptsTip")} style={{ marginLeft: 8, fontWeight: 500 }}>
                  {t("skills.scripts")}
                </span>
              )}
            </b>
            {s.installed ? (
              <span className="state up">{t("installed")}</span>
            ) : (
              <button className="btn small" disabled={!!getting} onClick={() => install(s)}>
                {getting === (s.path || s.id) ? (
                  <>
                    <LoaderCircle className="spin" /> {t("installing")}
                  </>
                ) : (
                  <>
                    <Download /> {t("common:actions.install")}
                  </>
                )}
              </button>
            )}
            <small title={s.description}>{s.description || t("skills.noDescription")}</small>
            <small>
              {[
                t("skills.files", { count: s.files }),
                size(s.bytes),
                /license/i.test(s.license) && s.license.length > 20 ? t("skills.licence") : s.license,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
        ))}
      {Array.isArray(offered) && !offered.length && (
        <div className="src">
          <span className="muted">{t("skills.repo.empty")}</span>
        </div>
      )}
    </div>
  );
}
