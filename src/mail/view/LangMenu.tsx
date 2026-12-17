// Translate in the reading view: the button, and its menu of languages (one typed is taken as typed).
import { Check, Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LANGS, langName } from "../langs";
import type { Msg } from "../types";
import type { Translator } from "./useTranslate";

interface Props {
  tx: Translator;
  current: Msg;
  model: string;
  /** The open email is shown translated. */
  told: boolean;
}

export function LangMenu({ tx, current, model, told }: Props) {
  const { t } = useTranslation("mail");
  const { langs, setLangs, lang, langPop, translate } = tx;
  const offered = langs
    ? [...new Set([lang, ...LANGS])].filter((l) =>
        `${l} ${langName(l)}`.toLowerCase().includes(langs.find.trim().toLowerCase()),
      )
    : [];
  return (
    <span className="mail-pop" ref={langPop}>
      <button
        className={`mail-ai${told || langs ? " on" : ""}`}
        disabled={!model || !current.text.trim()}
        aria-haspopup="listbox"
        aria-expanded={!!langs}
        onClick={() => setLangs((l) => (l ? null : { find: "" }))}
      >
        <Languages /> {t("read.translate")}
      </button>
      {langs && (
        <div className="menu down mail-langs" role="listbox">
          <input
            className="menu-find"
            autoFocus
            placeholder={t("read.languagePlaceholder")}
            value={langs.find}
            onChange={(e) => setLangs({ find: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                translate(current, offered[0] || langs.find);
              }
            }}
          />
          <div className="menu-list">
            {offered.map((l) => (
              <button
                type="button"
                key={l}
                role="option"
                aria-selected={l === lang}
                className={`menu-item${l === lang ? " on" : ""}`}
                onClick={() => translate(current, l)}
              >
                <span className="grow">{langName(l)}</span>
                {l === lang ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
            {!offered.length && (
              <div className="menu-empty">{t("read.translateTyped", { language: langs.find.trim() })}</div>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
