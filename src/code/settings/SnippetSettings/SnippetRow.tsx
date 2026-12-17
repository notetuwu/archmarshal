// One of the person's own snippets in Settings: its prefix and what it is, Edit and Remove; open, the fields to edit.
import { Trans, useTranslation } from "react-i18next";
import { Pencil, X } from "lucide-react";
import { formatList } from "../../../i18n/format";
import { whole, type Row } from "./rows";

export function SnippetRow({
  r,
  open,
  setOpen,
  edit,
  remove,
}: {
  r: Row;
  open: number | null;
  setOpen: (id: number | null) => void;
  edit: (id: number, patch: Partial<Row>) => void;
  remove: (r: Row) => void;
}) {
  const { t } = useTranslation("codeTools");
  return (
    <div>
      <div className={`snip-row${open === r.id ? " on" : ""}`}>
        <span className="snip-prefix" title={r.prefix}>
          {r.prefix || t("snippetSettings.noPrefix")}
        </span>
        <span className="snip-what">
          <span>{r.description || (r.body ? r.body.split("\n")[0] : t("snippetSettings.new"))}</span>
          <small>
            {!whole(r)
              ? t("snippetSettings.incomplete")
              : r.scope
                ? formatList(
                    r.scope
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                    "unit",
                  )
                : t("snippetSettings.allLanguages")}
          </small>
        </span>
        <span className="snip-acts">
          <button
            className={`icon-btn${open === r.id ? " on" : ""}`}
            title={open === r.id ? t("snippetSettings.closeTip") : t("snippetSettings.editTip")}
            aria-expanded={open === r.id}
            onClick={() => setOpen(open === r.id ? null : r.id)}
          >
            <Pencil />
          </button>
          <button className="icon-btn" title={t("snippetSettings.removeTip")} onClick={() => remove(r)}>
            <X />
          </button>
        </span>
      </div>
      {open === r.id && (
        <div className="snip-edit">
          <label className="field">
            {t("snippetSettings.prefix")}
            <input
              autoFocus={!r.prefix}
              value={r.prefix}
              spellCheck={false}
              placeholder="log"
              onChange={(e) => edit(r.id, { prefix: e.target.value })}
            />
          </label>
          <label className="field">
            {t("snippetSettings.description")}
            <input
              value={r.description}
              placeholder={t("snippetSettings.descriptionPlaceholder")}
              onChange={(e) => edit(r.id, { description: e.target.value })}
            />
          </label>
          <label className="field wide" title={t("snippetSettings.languagesTip")}>
            {t("snippetSettings.languages")}
            <input
              value={r.scope}
              spellCheck={false}
              placeholder="typescript, typescriptreact"
              list="snip-langs"
              onChange={(e) => edit(r.id, { scope: e.target.value })}
            />
          </label>
          <label className="field wide">
            {t("snippetSettings.body")}
            <textarea
              value={r.body}
              spellCheck={false}
              wrap="off"
              placeholder={'console.log("${1:name}:", ${1:name});$0'}
              onChange={(e) => edit(r.id, { body: e.target.value })}
              onKeyDown={(e) => {
                // Tab makes a tab here (one step of indentation when the snippet goes in); Shift+Tab leaves the field.
                if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
                e.preventDefault();
                const area = e.currentTarget,
                  a = area.selectionStart,
                  b = area.selectionEnd;
                area.setRangeText("\t", a, b, "end");
                edit(r.id, { body: area.value });
              }}
            />
          </label>
          <span className="snip-hint">
            <Trans t={t} i18nKey="snippetSettings.bodyHint" components={{ code: <code /> }} />
          </span>
        </div>
      )}
    </div>
  );
}
