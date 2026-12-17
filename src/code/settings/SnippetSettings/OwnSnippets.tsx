// Settings → Code editor → Snippets → Yours: the person's own snippets, to find, add, edit, remove and bring in.
import { Trans, useTranslation } from "react-i18next";
import { Check, LoaderCircle, Plus, TriangleAlert, Undo2, Upload } from "lucide-react";
import { LANGUAGES } from "../../ext/snippets/builtin";
import { useOwnSnippets } from "./useOwnSnippets";
import { SnippetRow } from "./SnippetRow";

export function OwnSnippets() {
  const { t } = useTranslation("codeTools");
  const {
    rows,
    error,
    note,
    open,
    setOpen,
    query,
    setQuery,
    gone,
    pickFile,
    load,
    edit,
    add,
    remove,
    undo,
    bringIn,
    shown,
  } = useOwnSnippets();
  return (
    <>
      <p className="muted">
        <Trans t={t} i18nKey="snippetSettings.lead" components={{ code: <code /> }} />
      </p>
      <div className="snip-head">
        {rows && rows.length > 6 && (
          <input
            type="search"
            placeholder={t("snippetSettings.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t("snippetSettings.searchPlaceholder")}
          />
        )}
        <span className="fill" />
        {note && (
          <span className={`set-note${note.warn ? " warn" : ""}`}>
            {note.warn ? <TriangleAlert /> : <Check />} {note.text}
          </span>
        )}
        <input
          ref={pickFile}
          type="file"
          accept=".json,.code-snippets,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void bringIn(f);
          }}
        />
        <button
          className="btn small"
          disabled={!rows}
          title={t("snippetSettings.importTip")}
          onClick={() => pickFile.current?.click()}
        >
          <Upload /> {t("snippetSettings.import")}
        </button>
        <button className="btn small" disabled={!rows} onClick={add}>
          <Plus /> {t("snippetSettings.new")}
        </button>
      </div>
      {!rows && !error && (
        <p className="muted">
          <LoaderCircle className="spin" /> {t("snippetSettings.loading")}
        </p>
      )}
      {error && (
        <span className="msg-error">
          <TriangleAlert /> {t("snippetSettings.loadError", { error })}{" "}
          <button className="link-btn" onClick={load}>
            {t("common:actions.tryAgain")}
          </button>
        </span>
      )}
      {rows && !rows.length && (
        <div className="box">
          <p className="empty">{t("snippetSettings.empty")}</p>
        </div>
      )}
      {rows && rows.length > 0 && !shown.length && (
        <div className="box">
          <p className="empty">{t("snippetSettings.noMatch", { query: query.trim() })}</p>
        </div>
      )}
      {shown.length > 0 && (
        <div className="box links">
          {shown.map((r) => (
            <SnippetRow key={r.id} r={r} open={open} setOpen={setOpen} edit={edit} remove={remove} />
          ))}
        </div>
      )}
      <datalist id="snip-langs">
        {LANGUAGES.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {gone && (
        <div className="snip-foot">
          <span>
            {t("snippetSettings.removedToast", {
              name: gone.row.description || gone.row.prefix || t("snippetSettings.new"),
            })}
          </span>
          <button className="link-btn" onClick={undo}>
            <Undo2 /> {t("common:actions.undo")}
          </button>
        </div>
      )}
    </>
  );
}
