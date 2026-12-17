// The bar along the top of the folder picker: Back and Up, the path (a click on its empty part makes it a field to
// type or paste into), Paste and New folder; and what was wrong with a typed path, under it.
import { ArrowLeft, ClipboardPaste, CornerLeftUp, Monitor, Plus, TriangleAlert } from "lucide-react";
import type { Picker } from "./useFolderPicker";

export function PathBar({ p }: { p: Picker }) {
  const { t, back, goBack, at, up, typing, setTyping, typeError, setTypeError, goTyped, listRef, pathRef, crumbs, go } =
    p;
  const { paste, list, setNaming } = p;
  return (
    <>
      <div className="dp-bar">
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.back")}
          disabled={!back.length}
          onClick={goBack}
        >
          <ArrowLeft />
        </button>
        <button type="button" className="icon-btn" title={t("folderPicker.up")} disabled={!at} onClick={up}>
          <CornerLeftUp />
        </button>
        {typing != null ? (
          <input
            className={`dp-path dp-type${typeError ? " bad" : ""}`}
            autoFocus
            spellCheck={false}
            aria-label={t("folderPicker.pathAria")}
            placeholder={t("folderPicker.pathPlaceholder")}
            value={typing}
            onChange={(e) => {
              setTyping(e.target.value);
              setTypeError("");
            }}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => {
              if (!typeError) setTyping(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                goTyped(typing);
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setTyping(null);
                setTypeError("");
                listRef.current?.focus();
              }
            }}
          />
        ) : (
          <div
            className="dp-path"
            ref={pathRef}
            title={t("folderPicker.pathTip")}
            onClick={(e) => {
              if (e.target === e.currentTarget) setTyping(at || "");
            }}
          >
            <button
              type="button"
              className={at ? "" : "on"}
              onClick={() => {
                if (at) go("");
              }}
            >
              <Monitor />
              {t("folderPicker.computer")}
            </button>
            {crumbs.map((c, i) => (
              <span key={c.path}>
                <span className="dp-sep">›</span>
                <button
                  type="button"
                  className={i === crumbs.length - 1 ? "on" : ""}
                  title={c.path}
                  onClick={() => {
                    if (i < crumbs.length - 1) go(c.path);
                  }}
                >
                  {c.name}
                </button>
              </span>
            ))}
          </div>
        )}
        <button type="button" className="btn" title={t("folderPicker.pasteTip")} onClick={paste}>
          <ClipboardPaste /> {t("folderPicker.paste")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!at || !list}
          onClick={() => {
            setNaming(true);
            listRef.current?.scrollTo({ top: 0 });
          }}
        >
          <Plus /> {t("folderPicker.newFolder")}
        </button>
      </div>
      {typeError && (
        <div className="dp-type-error">
          <TriangleAlert /> {typeError}
        </div>
      )}
    </>
  );
}
