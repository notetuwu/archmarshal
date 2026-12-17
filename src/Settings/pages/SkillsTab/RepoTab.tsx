// Settings → Skills, the Repository tab: the repositories to get skills from (one picked, its skills listed), and
// adding another.
import { Trans, useTranslation } from "react-i18next";
import { ExternalLink, Plus, RefreshCw, X } from "lucide-react";
import { post } from "../../../api";
import type { SkillRef } from "../../../SkillReader";
import { OfferedList } from "./OfferedList";
import type { Offered, View } from "./types";

interface Props {
  view: View;
  source: string;
  setSource: (s: string) => void;
  offered: Offered[] | "loading" | null;
  look: (from: string, fresh?: boolean) => void;
  act: (work: () => Promise<View>) => Promise<boolean>;
  getting: string;
  install: (s: Offered) => void;
  setReading: (s: SkillRef) => void;
  /** The repository being typed in, and adding it. */
  adding: string;
  setAdding: (s: string) => void;
  addSource: () => void;
}

export function RepoTab(props: Props) {
  const { view, source, setSource, offered, look, act, getting, install, setReading } = props;
  const { adding, setAdding, addSource } = props;
  const { t } = useTranslation("settings");
  return (
    <>
      <div className="box">
        <div className="row">
          <span className="muted small">{t("skills.repo.from")}</span>
          <div className="seg">
            {view.sources.map((s) => (
              <button key={s} className={source === s ? "on" : ""} onClick={() => setSource(s)}>
                {s}
              </button>
            ))}
          </div>
          <a
            className="link-btn"
            href={`https://github.com/${source}`}
            target="_blank"
            rel="noreferrer"
            title={t("skills.repo.openTip")}
          >
            GitHub <ExternalLink />
          </a>
          <span className="fill" />
          {source !== view.defaultSource && (
            <button
              className="icon-btn"
              title={t("skills.repo.removeTip", { source })}
              onClick={() =>
                act(() => post<View>("/api/skills/sources", { remove: source })).then(() =>
                  setSource(view.defaultSource),
                )
              }
            >
              <X />
            </button>
          )}
          <button
            className="icon-btn"
            title={t("common:actions.refresh")}
            disabled={offered === "loading"}
            onClick={() => look(source, true)}
          >
            <RefreshCw className={offered === "loading" ? "spin" : ""} />
          </button>
        </div>
        <OfferedList offered={offered} source={source} getting={getting} install={install} setReading={setReading} />
      </div>

      <h2>{t("skills.repo.addTitle")}</h2>
      <div className="box">
        <span className="muted">{t("skills.repo.addAbout")}</span>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            addSource();
          }}
        >
          <input
            style={{ flex: 1, minWidth: 220 }}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            placeholder={t("skills.repo.addPlaceholder")}
            spellCheck={false}
          />
          <button className="btn" disabled={!adding.trim()}>
            <Plus /> {t("common:actions.add")}
          </button>
        </form>
        <span className="muted small">
          <Trans t={t} i18nKey="skills.repo.own" components={{ code: <code /> }} />
        </span>
      </div>
    </>
  );
}
