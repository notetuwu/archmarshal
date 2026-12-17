// Settings → Code editor → Saving: when a file's changes are written to disk, and whether it's formatted then; and
// Formatting: which Prettier formats files (a folder's own, else the one downloaded here: server/code/format/).
import { askConfirm } from "../../Ask";
import { formatNumber } from "../../i18n/format";
import { useCallback, useEffect, useState } from "react";
import { Download, LoaderCircle, Trash2, TriangleAlert } from "lucide-react";
import { autoSave, setAutoSave, useAutoSave } from "../autosave";
import { formatInfo, installPrettier, removePrettier, type FormatInfo } from "../ext/format/store";
import { forgetPrettier } from "../ext/format/choice";
import { FormatterKinds } from "../ext/format/FormatterKinds";
import { Trans, useTranslation } from "react-i18next";

export function SaveSettings() {
  const { t } = useTranslation("codeTools");
  const s = useAutoSave();
  return (
    <>
      <div className="box">
        <div className="row">
          <div className="seg" role="group" aria-label={t("save.modeAria")}>
            <button type="button" className={s.mode === "off" ? "on" : ""} onClick={() => setAutoSave({ mode: "off" })}>
              {t("save.off")}
            </button>
            <button
              type="button"
              className={s.mode === "delay" ? "on" : ""}
              onClick={() => setAutoSave({ mode: "delay" })}
            >
              {t("save.delay")}
            </button>
            <button
              type="button"
              className={s.mode === "leave" ? "on" : ""}
              title={t("save.leaveTip")}
              onClick={() => setAutoSave({ mode: "leave" })}
            >
              {t("save.leave")}
            </button>
          </div>
          {s.mode === "delay" && (
            <label className="row save-delay">
              <Trans
                t={t}
                i18nKey="save.after"
                count={s.delay / 1000}
                components={{
                  input: (
                    <input
                      type="number"
                      min={0.2}
                      max={60}
                      step={0.1}
                      value={s.delay / 1000}
                      onChange={(e) =>
                        setAutoSave({ delay: Math.round(Number(e.target.value) * 1000) || autoSave().delay })
                      }
                    />
                  ),
                }}
              />
            </label>
          )}
        </div>
        <span className="muted small">{s.mode === "off" ? t("save.offHint") : t("save.autoHint")}</span>
        <label className="check">
          <input type="checkbox" checked={s.format} onChange={(e) => setAutoSave({ format: e.target.checked })} />{" "}
          {t("format.onSave")}
        </label>
      </div>
      <h2>{t("save.formatting")}</h2>
      <PrettierSettings />
      <FormatterKinds />
    </>
  );
}

/** Which Prettier formats files: a folder's own, else the downloaded one (installed or removed here). */
function PrettierSettings() {
  const { t } = useTranslation("codeTools");
  const [info, setInfo] = useState<FormatInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => formatInfo().then(setInfo, (e) => setError((e as Error).message)), []);
  useEffect(() => {
    load();
  }, [load]);
  const act = async (how: "install" | "remove") => {
    setBusy(true);
    setError("");
    try {
      setInfo(how === "install" ? await installPrettier() : await removePrettier());
    } catch (e) {
      setError((e as Error).message);
    }
    // (The status bar's formatter asks again which Prettier there is.)
    forgetPrettier();
    setBusy(false);
  };
  const d = info?.download;
  return (
    <>
      <p className="muted small">{t("prettier.lead")}</p>
      {!info && !error && (
        <p className="muted">
          <LoaderCircle className="spin" /> {t("prettier.checking")}
        </p>
      )}
      {info && d && (
        <div className="box links">
          <div className="lsp-row">
            <span className="lsp-name">
              <b>{t("prettier.own")}</b>
              <small className="muted">{t("prettier.ownHint")}</small>
            </span>
            <span className="lsp-state">
              {info.folders.length ? (
                info.folders.map((f) => (
                  <small key={f.root} className="muted" title={f.root}>
                    {f.own
                      ? t("prettier.folderVersion", { folder: f.root.split(/[\\/]/).pop(), version: f.own })
                      : t("prettier.folderNone", { folder: f.root.split(/[\\/]/).pop() })}
                  </small>
                ))
              ) : (
                <small className="muted">{t("prettier.ownEmpty")}</small>
              )}
            </span>
            <span className="lsp-acts" />
          </div>
          <div className="lsp-row">
            <span className="lsp-name">
              <b>{t("prettier.download")}</b>
              <small className="muted">{t("prettier.downloadHint")}</small>
            </span>
            <span className="lsp-state">
              {d.installing || busy ? (
                <span className="state">
                  <LoaderCircle className="spin" /> {d.installing ? t("packs.installing") : t("prettier.working")}
                </span>
              ) : d.ready ? (
                <span className="state up">{t("packs.installedState")}</span>
              ) : (
                <span className="state">{t("format.hint.notInstalled")}</span>
              )}
              <small className="muted">
                {d.ready ? `prettier ${d.version || ""}` : t("prettier.size", { size: formatNumber(d.size) })}
              </small>
              {d.error && !d.installing && (
                <small className="msg-error">
                  <TriangleAlert /> {d.error}
                </small>
              )}
            </span>
            <span className="lsp-acts">
              {!d.ready && !d.installing && (
                <button
                  className="btn small"
                  disabled={busy || !info.npm}
                  title={info.npm ? t("prettier.installTip") : t("prettier.needsNpm")}
                  onClick={() => act("install")}
                >
                  <Download /> {t("common:actions.install")}
                </button>
              )}
              {d.ready && !d.installing && (
                <button
                  className="icon-btn"
                  disabled={busy}
                  title={t("prettier.removeTip")}
                  onClick={async () => {
                    if (
                      await askConfirm({
                        ask: t("prettier.removeConfirm"),
                        ok: t("common:actions.remove"),
                        danger: true,
                      })
                    )
                      act("remove");
                  }}
                >
                  <Trash2 />
                </button>
              )}
            </span>
          </div>
        </div>
      )}
      {info && !info.npm && !d?.ready && <p className="muted small">{t("prettier.noNode")}</p>}
      {error && (
        <span className="msg-error">
          <TriangleAlert /> {error}
        </span>
      )}
    </>
  );
}
