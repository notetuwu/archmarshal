// The rows of the theme editor: each kind of code with its colour, italic and bold, then the editor's own colours;
// each with a way back to the theme it's based on.
import { useTranslation } from "react-i18next";
import { Bold, Italic, Undo2 } from "lucide-react";
import { KINDS, UI_PARTS, type OwnLook, type OwnTheme, type UiKey } from "../../ext/codeTheme/own";
import type { Matcher } from "../../ext/codeTheme/match";
import { Colour } from "./Colour";

export function ThemeRows({
  theme,
  m,
  at,
  setAt,
  baseName,
  setKind,
  setUi,
}: {
  theme: OwnTheme;
  m: Matcher;
  at: string;
  setAt: (kind: string) => void;
  baseName: string;
  setKind: (id: string, look: OwnLook | null) => void;
  setUi: (key: UiKey, c: string | null) => void;
}) {
  const { t } = useTranslation("codeTools");
  return (
    <>
      <div className="menu-head">
        <span>{t("themeEditor.code")}</span>
      </div>
      {KINDS.map((k) => {
        const own = theme.kinds[k.id],
          l = m.look(k.stack),
          color = l.color || m.ui.fg;
        const style = (bit: number) => setKind(k.id, { ...own, style: (own?.style ?? l.style & 3) ^ bit });
        return (
          <div
            key={k.id}
            data-kind={k.id}
            className={`cte-row${k.id === at ? " at" : ""}${own ? " own" : ""}`}
            onFocus={() => setAt(k.id)}
            onPointerDown={() => setAt(k.id)}
          >
            <span className="cte-what">
              <b>{t(k.name)}</b>
              <code
                style={{
                  color,
                  fontStyle: l.style & 1 ? "italic" : undefined,
                  fontWeight: l.style & 2 ? 700 : undefined,
                  background: m.ui.bg,
                }}
              >
                {k.eg}
              </code>
            </span>
            <Colour value={color} label={t(k.name)} onChange={(c) => setKind(k.id, { ...own, color: c })} />
            <button
              type="button"
              className={`icon-btn cte-style${l.style & 1 ? " on" : ""}`}
              aria-pressed={!!(l.style & 1)}
              title={t("themeEditor.italic")}
              onClick={() => style(1)}
            >
              <Italic />
            </button>
            <button
              type="button"
              className={`icon-btn cte-style${l.style & 2 ? " on" : ""}`}
              aria-pressed={!!(l.style & 2)}
              title={t("themeEditor.bold")}
              onClick={() => style(2)}
            >
              <Bold />
            </button>
            <button
              type="button"
              className="icon-btn cte-back"
              disabled={!own}
              title={own ? t("themeEditor.resetTip", { base: baseName }) : t("themeEditor.unchanged")}
              onClick={() => setKind(k.id, null)}
            >
              <Undo2 />
            </button>
          </div>
        );
      })}
      <div className="menu-head">
        <span>{t("themeEditor.editor")}</span>
      </div>
      {UI_PARTS.map((p) => (
        <div key={p.key} className={`cte-row${theme.ui[p.key] ? " own" : ""}`}>
          <span className="cte-what">
            <b>{t(p.name)}</b>
            {p.about && <small className="muted">{t(p.about)}</small>}
          </span>
          <Colour
            value={m.ui[p.key] || (p.key === "line" ? m.ui.bg : m.ui.fg)}
            label={t(p.name)}
            onChange={(c) => setUi(p.key, c)}
          />
          <span className="cte-gap" />
          <button
            type="button"
            className="icon-btn cte-back"
            disabled={!theme.ui[p.key]}
            title={theme.ui[p.key] ? t("themeEditor.resetTip", { base: baseName }) : t("themeEditor.unchanged")}
            onClick={() => setUi(p.key, null)}
          >
            <Undo2 />
          </button>
        </div>
      ))}
    </>
  );
}
