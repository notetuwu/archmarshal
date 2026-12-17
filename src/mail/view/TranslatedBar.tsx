// Over an email shown in another language: that it's being translated or was, the original or the translation, and
// stop or close.
import { Languages, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { langName } from "../langs";
import type { Translator } from "./useTranslate";

interface Props {
  told: NonNullable<Translator["tr"]>;
  tx: Translator;
}

export function TranslatedBar({ told, tx }: Props) {
  const { t } = useTranslation("mail");
  const { setTr, trans } = tx;
  return (
    <div className="mail-translated">
      <Languages />
      {told.error ? (
        <span className="warn">
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {told.error}
        </span>
      ) : (
        <span>
          {told.busy ? (
            <>
              {t("read.translating", { language: langName(told.lang) })}
              <span className="dots" />
            </>
          ) : (
            t("read.translated", { language: langName(told.lang) })
          )}
        </span>
      )}
      <span className="fill" />
      {!!told.text && (
        <button className="link-btn" onClick={() => setTr({ ...told, show: !told.show })}>
          {told.show ? t("read.showOriginal") : t("read.showTranslation")}
        </button>
      )}
      <button
        className="icon-btn"
        title={told.busy ? t("read.stopTranslatingTip") : t("read.closeTranslationTip")}
        onClick={() => {
          trans.current?.abort();
          setTr(null);
        }}
      >
        <X />
      </button>
    </div>
  );
}
