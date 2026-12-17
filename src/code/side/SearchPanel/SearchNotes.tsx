// The Search tab's line under the fields: what's wrong with the pattern, an error, what to do first, "searching",
// nothing found (with a hint), or how many results in how many files, with "again" and "fold all".
import { ChevronsDownUp, ChevronsUpDown, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import type { Opts, Result } from "./search-shared";

export function SearchNotes({
  wrong,
  error,
  query,
  folders,
  found,
  busy,
  opts,
  include,
  exclude,
  allFolded,
  setFolded,
  searchNow,
}: {
  wrong: string | null;
  error: string;
  query: string;
  /** How many folders are searched. */
  folders: number;
  found: Result | null;
  busy: boolean;
  opts: Opts;
  include: string;
  exclude: string;
  allFolded: boolean;
  setFolded: (f: ReadonlySet<string>) => void;
  searchNow: () => void;
}) {
  const { t } = useTranslation("codeTools");
  const results = (n: number) => t("search.results", { count: n, n: formatNumber(n) });
  const filesN = (n: number) => t("search.files", { count: n, n: formatNumber(n) });
  const sum = !found
    ? ""
    : !found.count
      ? ""
      : found.more === "many"
        ? t("search.tooMany", { count: found.count, n: formatNumber(found.count) })
        : found.more === "slow"
          ? t("search.tooSlow", { count: found.count, n: formatNumber(found.count) })
          : t("search.summary", { results: results(found.count), files: filesN(found.groups.length) });

  return wrong ? (
    <div className="cs-note warn">
      <TriangleAlert />
      <span>{t("search.badRegex", { error: wrong })}</span>
    </div>
  ) : error ? (
    <div className="cs-note warn">
      <TriangleAlert />
      <span>{error}</span>
      <button type="button" className="link-btn" onClick={searchNow}>
        {t("common:actions.tryAgain")}
      </button>
    </div>
  ) : !query ? (
    <div className="cs-note">
      <span>{folders > 1 ? t("search.emptyFolders", { count: folders }) : t("search.emptyFolder")}</span>
    </div>
  ) : !found ? (
    <div className="cs-note">
      <LoaderCircle className="spin" />
      <span>{t("search.searching")}</span>
    </div>
  ) : !found.count ? (
    <div className="cs-note">
      <span>
        {[
          found.more === "slow"
            ? t("search.slowNothing", { query: found.query })
            : t("search.nothing", { query: found.query, count: found.looked, n: formatNumber(found.looked) }),
          ...(found.more === "slow"
            ? opts.regex
              ? [t("search.simplerPattern")]
              : []
            : include || exclude
              ? [t("search.checkFilters")]
              : opts.matchCase || opts.wholeWord
                ? [t("search.checkOptions")]
                : []),
        ].join(" ")}
      </span>
      {busy && <LoaderCircle className="spin" />}
    </div>
  ) : (
    <div className={`srch-sum${found.more ? " warn" : ""}`}>
      <span aria-live="polite">{sum}</span>
      {busy && <LoaderCircle className="spin" aria-label={t("search.searching")} />}
      <button type="button" className="icon-btn" title={t("search.againTip")} onClick={searchNow}>
        <RefreshCw />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={allFolded ? t("problems.expandAllTip") : t("problems.collapseAllTip")}
        onClick={() => setFolded(allFolded ? new Set() : new Set(found.groups.map((g) => g.key)))}
      >
        {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
      </button>
    </div>
  );
}
