// The Search tab's fields: what to find (with switches for capitals, whole words and regular expressions), what to
// put in its place with "replace all", and behind "more" which files to look in and which to leave out.
import type { FocusEvent, KeyboardEvent, RefObject } from "react";
import { CaseSensitive, Ellipsis, LoaderCircle, Regex, Replace, ReplaceAll, Search, WholeWord, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { keysOf, label } from "../../../commands";
import { kept } from "../../files";
import type { Opts } from "./search-shared";

export function SearchFields({
  query,
  setQuery,
  queryEl,
  fieldKeys,
  seed,
  byPointer,
  opts,
  flip,
  wrong,
  to,
  setTo,
  canReplace,
  replacing,
  replaceAll,
  more,
  setMore,
  include,
  setInclude,
  exclude,
  setExclude,
}: {
  query: string;
  setQuery: (q: string) => void;
  queryEl: RefObject<HTMLInputElement | null>;
  fieldKeys: (e: KeyboardEvent<HTMLInputElement>) => void;
  seed: (e: FocusEvent) => void;
  byPointer: RefObject<boolean>;
  opts: Opts;
  flip: (k: keyof Opts) => void;
  wrong: string | null;
  to: string;
  setTo: (to: string) => void;
  /** There are results to replace. */
  canReplace: boolean;
  replacing: boolean;
  replaceAll: () => void;
  more: boolean;
  setMore: (more: boolean) => void;
  include: string;
  setInclude: (s: string) => void;
  exclude: string;
  setExclude: (s: string) => void;
}) {
  const { t } = useTranslation("codeTools");
  const key = keysOf("side.search")[0];
  return (
    <div className="srch-fields">
      <div className={`srch-field${wrong ? " bad" : ""}`}>
        <Search />
        <input
          ref={queryEl}
          value={query}
          spellCheck={false}
          placeholder={t("search.placeholder")}
          aria-label={t("search.aria")}
          title={key ? t("search.keyTip", { key: label(key) }) : t("search.aria")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={fieldKeys}
          onPointerDown={() => {
            byPointer.current = document.activeElement !== queryEl.current;
          }}
          onFocus={seed}
        />
        <span className="srch-opts">
          {query && (
            <button
              type="button"
              className="icon-btn"
              title={t("search.clearTip")}
              onClick={() => {
                setQuery("");
                queryEl.current?.focus();
              }}
            >
              <X />
            </button>
          )}
          <button
            type="button"
            className={`icon-btn${opts.matchCase ? " on" : ""}`}
            aria-pressed={opts.matchCase}
            title={t("search.matchCase")}
            onClick={() => flip("matchCase")}
          >
            <CaseSensitive />
          </button>
          <button
            type="button"
            className={`icon-btn${opts.wholeWord ? " on" : ""}`}
            aria-pressed={opts.wholeWord}
            title={t("search.wholeWord")}
            onClick={() => flip("wholeWord")}
          >
            <WholeWord />
          </button>
          <button
            type="button"
            className={`icon-btn${opts.regex ? " on" : ""}`}
            aria-pressed={opts.regex}
            title={t("search.regex")}
            onClick={() => flip("regex")}
          >
            <Regex />
          </button>
        </span>
      </div>
      <div className="srch-line">
        <div className="srch-field">
          <Replace />
          <input
            value={to}
            spellCheck={false}
            placeholder={t("search.replacePlaceholder")}
            aria-label={t("search.replacePlaceholder")}
            title={opts.regex ? t("search.replaceRegexTip") : undefined}
            onChange={(e) => setTo(e.target.value)}
            onKeyDown={fieldKeys}
          />
        </div>
        <span className="srch-acts">
          <button
            type="button"
            className="icon-btn"
            disabled={!canReplace || replacing}
            title={t("search.replaceAllTip")}
            onClick={replaceAll}
          >
            {replacing ? <LoaderCircle className="spin" /> : <ReplaceAll />}
          </button>
          <button
            type="button"
            className={`icon-btn${more ? " on" : ""}`}
            aria-expanded={more}
            title={
              more
                ? t("search.hideFiltersTip")
                : include || exclude
                  ? t("search.filtersSetTip")
                  : t("search.showFiltersTip")
            }
            onClick={() => {
              kept.set("code-search-more", !more);
              setMore(!more);
            }}
          >
            <Ellipsis />
            {!more && (include || exclude) && <i />}
          </button>
        </span>
      </div>
      {more && (
        <>
          <label className="srch-glob">
            <span>{t("search.include")}</span>
            <input
              value={include}
              spellCheck={false}
              placeholder="src, *.ts, docs/**/*.md"
              title={t("search.includeTip")}
              onChange={(e) => setInclude(e.target.value)}
              onKeyDown={fieldKeys}
            />
          </label>
          <label className="srch-glob">
            <span>{t("search.exclude")}</span>
            <input
              value={exclude}
              spellCheck={false}
              placeholder="*.min.js, tests"
              title={t("search.excludeTip")}
              onChange={(e) => setExclude(e.target.value)}
              onKeyDown={fieldKeys}
            />
          </label>
        </>
      )}
    </div>
  );
}
