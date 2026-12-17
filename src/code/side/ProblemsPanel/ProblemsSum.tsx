// The Problems tab's summary: how many errors, warnings and hints, whether the servers are still checking, and in one
// line what isn't covered (a server missing, files only checked while open, not every file listed).
import { CircleX, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { run } from "../../../commands";
import { formatList, formatNumber } from "../../../i18n/format";
import type { LspReach } from "../../lsp";

export function ProblemsSum({
  errors,
  warnings,
  hints,
  checking,
  reach,
  ready,
  listed,
}: {
  errors: number;
  warnings: number;
  hints: number;
  checking: boolean;
  reach: { servers: LspReach[]; rest: { n: number; exts: string[] } };
  /** The editors are there. */
  ready: boolean;
  listed: { more: boolean } | null;
}) {
  const { t } = useTranslation("codeTools");
  // ---- What it covers, in one line when it isn't every file ----
  const missing = reach.servers.filter((r) => r.state === "missing");
  const rest = reach.rest,
    kinds = formatList(rest.exts.map((e) => `.${e}`));
  const cover =
    !ready || !listed
      ? ""
      : missing.length
        ? t("problems.cover.missing", { count: missing.length, names: formatList(missing.map((r) => r.name)) })
        : rest.n
          ? t("problems.cover.openOnly", { count: rest.n, n: formatNumber(rest.n), kinds })
          : !reach.servers.length
            ? t("problems.cover.none")
            : listed.more
              ? t("problems.cover.more")
              : "";
  return (
    <>
      <div className="pb-sum">
        <span title={t("problems.errors", { count: errors, n: formatNumber(errors) })}>
          <CircleX className="pb-error" />
          {formatNumber(errors)}
        </span>
        <span title={t("problems.warnings", { count: warnings, n: formatNumber(warnings) })}>
          <TriangleAlert className="pb-warning" />
          {formatNumber(warnings)}
        </span>
        <span title={t("problems.hints", { count: hints, n: formatNumber(hints) })}>
          <Info className="pb-info" />
          {formatNumber(hints)}
        </span>
        {checking && (
          <span className="pb-checking">
            <LoaderCircle className="spin" />
            {t("problems.checking")}
          </span>
        )}
      </div>
      {cover && (
        <div className="cs-note pb-cover">
          <span>{cover}</span>
          {missing.length > 0 && (
            <button type="button" className="link-btn" onClick={() => run("settings.lsp")}>
              {t("problems.languageServers")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
