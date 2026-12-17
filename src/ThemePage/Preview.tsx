// A sample of the theme: a question and an answer, buttons, chips and a field, as the chat shows them.
import { Trans, useTranslation } from "react-i18next";

export function Preview() {
  const { t } = useTranslation("settings");
  return (
    <>
      <h2>{t("theme.preview")}</h2>
      <div className="box">
        <div className="rc-msg me" style={{ justifySelf: "end" }}>
          {t("theme.sample.ask")}
        </div>
        <div className="md">
          <p>
            <Trans
              t={t}
              i18nKey="theme.sample.answer"
              components={{ strong: <strong />, a: <a href="#" onClick={(e) => e.preventDefault()} /> }}
            />
          </p>
        </div>
        <div className="row">
          <button className="btn primary">{t("theme.sample.accept")}</button>
          <button className="btn">{t("theme.sample.other")}</button>
          <span className="chip ok">{t("theme.good")}</span>
          <span className="chip warn">{t("theme.sample.warning")}</span>
          <span className="chip">{t("theme.sample.quiet")}</span>
        </div>
        <input placeholder={t("theme.sample.field")} />
      </div>
    </>
  );
}
