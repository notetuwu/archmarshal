// The editor of one of the person's own code themes (Settings → Code editor → Code colours → Make your own): a few
// lines of code in the theme's colours at the left, and at the right each kind of code with its colour, italic and
// bold, then the editor's own colours. A click on a piece of the code goes to the kind that colours it. Every change
// is saved and shown at once, here and in every open file.
import { useRef, useState } from "react";
import { Copy, Trash2, Undo2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { OwnTheme } from "../../ext/codeTheme/own";
import { CODE_THEMES, matcherOf, newOwn, removeOwn, setCodeTheme } from "../../ext/codeTheme/store";
import { useThemeSave } from "./useThemeSave";
import { ThemeSample } from "./ThemeSample";
import { ThemeRows } from "./ThemeRows";

export function CodeThemeEditor({
  theme,
  onClose,
  onEdit,
}: {
  theme: OwnTheme;
  onClose: () => void;
  /** Another theme is to be edited (a copy that was made). */ onEdit: (id: string) => void;
}) {
  const { t } = useTranslation("codeTools");
  const [at, setAt] = useState("");
  const rows = useRef<HTMLDivElement>(null);
  const m = matcherOf(theme.id);
  const { waiting, save, now, setKind, setUi } = useThemeSave(theme);
  const base = CODE_THEMES.find((t) => t.id === theme.base);
  /** Goes to the row of a kind (a piece of the sample was clicked). */
  const show = (kind: string) => {
    if (!kind) return;
    setAt(kind);
    rows.current
      ?.querySelector<HTMLElement>(`[data-kind="${kind}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    rows.current?.querySelector<HTMLInputElement>(`[data-kind="${kind}"] .cte-hex`)?.focus({ preventScroll: true });
  };
  if (!m)
    return (
      <div className="cte">
        <p className="ct-note muted">
          <span className="dots">{t("themes.loading")}</span>
        </p>
      </div>
    );
  const changed = Object.keys(theme.kinds).length + Object.keys(theme.ui).length;
  const baseName = base?.name || theme.base;

  return (
    <div className="cte" aria-label={t("themeEditor.aria", { name: theme.name })}>
      <div className="cte-head">
        <input
          className="cte-name"
          aria-label={t("themeEditor.nameAria")}
          value={theme.name}
          maxLength={40}
          placeholder={t("themeEditor.namePlaceholder")}
          onChange={(e) => save({ ...now(), name: e.target.value })}
        />
        <span className="muted small cte-from">
          {changed
            ? t("themeEditor.basedOnChanged", { base: baseName, count: changed })
            : t("themeEditor.basedOn", { base: baseName })}
        </span>
        <span className="fill" />
        <button
          type="button"
          className="btn small"
          onClick={() => {
            const copy = newOwn(theme.id);
            setCodeTheme({ id: copy.id });
            onEdit(copy.id);
          }}
        >
          <Copy /> {t("themeEditor.duplicate")}
        </button>
        <button
          type="button"
          className="btn small"
          disabled={!changed}
          title={t("themeEditor.resetAllTip", { base: baseName })}
          onClick={() => save({ ...now(), kinds: {}, ui: {} })}
        >
          <Undo2 /> {t("themeEditor.resetAll")}
        </button>
        <button
          type="button"
          className="btn small"
          title={t("themeEditor.deleteTip", { base: baseName })}
          onClick={() => {
            waiting.current = null;
            removeOwn(theme.id);
            onClose();
          }}
        >
          <Trash2 /> {t("common:actions.delete")}
        </button>
        <button type="button" className="icon-btn" title={t("themeEditor.closeTip")} onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="cte-body">
        <ThemeSample m={m} at={at} show={show} />
        <div className="cte-rows" ref={rows}>
          <ThemeRows theme={theme} m={m} at={at} setAt={setAt} baseName={baseName} setKind={setKind} setUi={setUi} />
        </div>
      </div>
    </div>
  );
}
