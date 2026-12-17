// What the open file's language server is doing, in code mode's status bar.
import { useTranslation } from "react-i18next";
import { Check, Download, LoaderCircle, RotateCw, TriangleAlert } from "lucide-react";
import { formatList } from "../../i18n/format";
import { label, keysOf, run } from "../../commands";
import type { LspInfo } from "../lsp";

/** What the file's language server is doing, in the status bar: the problems in the file (a click lists them), or
 *  that it's being installed or started, or a button to install it, or why it stopped (a click starts it again). */
export function LspStatus({
  info,
  onInstall,
  onRestart,
}: {
  info: LspInfo;
  onInstall: () => void;
  onRestart: () => void;
}) {
  const { t } = useTranslation("code");
  const keys = keysOf("side.problems")[0];
  if (info.state === "missing")
    return (
      <button
        type="button"
        className="cs-status-btn"
        title={[t("codeSpace.lsp.installTip", { name: info.name }), info.message].filter(Boolean).join("\n")}
        onClick={onInstall}
      >
        <Download />
        {t("codeSpace.lsp.install", { name: info.name })}
      </button>
    );
  if (info.state === "installing")
    return (
      <span className="cs-status-lsp">
        <LoaderCircle className="spin" />
        {t("codeSpace.lsp.installing", { name: info.name })}
      </span>
    );
  if (info.state === "starting")
    return (
      <span className="cs-status-lsp">
        <LoaderCircle className="spin" />
        {t("codeSpace.lsp.starting", { name: info.name })}
      </span>
    );
  if (info.state === "failed" || info.state === "off")
    return (
      <button
        type="button"
        className="cs-status-btn warn"
        title={[info.message, t("codeSpace.lsp.restartTip", { name: info.name })].filter(Boolean).join("\n")}
        onClick={onRestart}
      >
        <TriangleAlert />
        {t("codeSpace.lsp.stopped", { name: info.name })}
        <RotateCw />
      </button>
    );
  const n = info.errors + info.warnings;
  return (
    <>
      {info.progress && (
        <span className="cs-status-lsp" title={info.progress}>
          <LoaderCircle className="spin" />
          {info.progress}
        </span>
      )}
      <button
        type="button"
        className={`cs-status-btn${info.errors ? " warn" : ""}`}
        title={
          keys
            ? t("codeSpace.withKey", { tip: t("codeSpace.lsp.problemsTip"), key: label(keys) })
            : t("codeSpace.lsp.problemsTip")
        }
        onClick={() => run("side.problems")}
      >
        {n ? <TriangleAlert /> : <Check />}
        {n
          ? formatList(
              [
                info.errors ? t("codeSpace.lsp.errors", { count: info.errors }) : "",
                info.warnings ? t("codeSpace.lsp.warnings", { count: info.warnings }) : "",
              ].filter(Boolean),
            )
          : t("codeSpace.lsp.noProblems")}
      </button>
    </>
  );
}
