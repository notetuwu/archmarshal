// The Google guide's first screen: how much help is wanted, guided or a quick checklist.
import { useTranslation } from "react-i18next";

export function ModeChoice({ brand, pick }: { brand: string; pick: (m: "guided" | "quick") => void }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <p className="wz-for">{t("guide.for")}</p>
      <h3>{t("guide.mode.title")}</h3>
      <div className="wz-body">
        <p>{t("guide.mode.about", { brand })}</p>
        <div className="wz-options">
          {(
            [
              ["guided", "guide.mode.guided", "guide.mode.guidedHint"],
              ["quick", "guide.mode.quick", "guide.mode.quickHint"],
            ] as const
          ).map(([m, name, text]) => (
            <button
              type="button"
              key={m}
              className="wz-option"
              onClick={() => {
                pick(m);
              }}
            >
              <b>{t(name)}</b>
              <span>{t(text)}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
