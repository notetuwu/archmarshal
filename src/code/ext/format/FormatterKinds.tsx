// Settings → Code editor → Formatting's "Formatter by kind of file": the kinds of file with a formatter of their own,
// each with its menu and a way back to by itself. The choice itself is choice.ts; index.ts honours it.
import i18n from "i18next";
import { useRef } from "react";
import { Check, ChevronDown, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { collator } from "../../../i18n/format";
import { setChoice, useChoices } from "./choice";
import { choicesOf, FORMATTER, langName, serverName, serverOf, type Choice } from "./langs";
import { useMenu } from "./useMenu";
import "../../css/format.css";

const choiceName = (lang: string, c: Choice) =>
  c === "auto" ? i18n.t("codeTools:format.automatic") : c === "prettier" ? FORMATTER : serverName(serverOf(lang));

/** Settings → Code editor → Formatting: the kinds of file with a formatter of their own, each with its menu and a way
 *  back to by itself. */
export function FormatterKinds() {
  const { t } = useTranslation("codeTools");
  const choices = useChoices();
  const langs = Object.keys(choices).sort((a, b) => collator().compare(langName(a), langName(b)));
  return (
    <div className="box links cs-fmt-kinds">
      <div className="lsp-row">
        <span className="lsp-name">
          <b>{t("format.kinds.label")}</b>
          <small className="muted">{langs.length ? t("format.kinds.othersHint") : t("format.kinds.allHint")}</small>
        </span>
        <span className="lsp-state">
          {langs.map((l) => (
            <span className="cs-fmt-kind" key={l}>
              <span className="cs-fmt-kind-name" title={t("format.kinds.langTip", { lang: langName(l), id: l })}>
                {langName(l)}
              </span>
              <KindMenu lang={l} choice={choices[l]} />
              <button
                type="button"
                className="icon-btn"
                title={t("format.kinds.resetTip", { lang: langName(l) })}
                onClick={() => setChoice(l, "auto")}
              >
                <Undo2 />
              </button>
            </span>
          ))}
          {!langs.length && <small className="muted">{t("format.kinds.empty")}</small>}
        </span>
        <span className="lsp-acts" />
      </div>
    </div>
  );
}
/** One kind's choice, as a menu. */
function KindMenu({ lang, choice }: { lang: string; choice: Choice }) {
  const { t } = useTranslation("codeTools");
  const wrap = useRef<HTMLDivElement>(null);
  const m = useMenu(wrap, "down");
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className={`btn small cs-fmt-pick${m.open ? " open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={m.open}
        title={t("format.forLang", { lang: langName(lang) })}
        onClick={m.toggle}
      >
        <span>{choiceName(lang, choice)}</span>
        <ChevronDown />
      </button>
      {m.open && (
        <div
          className={`menu ${m.up ? "up" : "down"}`}
          role="menu"
          tabIndex={-1}
          aria-label={t("format.forLang", { lang: langName(lang) })}
          onKeyDown={m.keys}
        >
          <div className="menu-list">
            {choicesOf(lang).map((c) => (
              <button
                type="button"
                key={c}
                role="menuitemradio"
                aria-checked={c === choice}
                className={`menu-item${c === choice ? " on" : ""}`}
                onClick={() => {
                  m.setOpen(false);
                  setChoice(lang, c);
                }}
              >
                <span className="grow">
                  {choiceName(lang, c)}
                  {c === "auto" && <small className="menu-hint"> {t("format.hint.autoBoth")}</small>}
                  {c === "server" && <small className="menu-hint"> {t("format.hint.server")}</small>}
                </span>
                {c === choice ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
