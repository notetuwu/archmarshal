// The rows of the Search tab's list: a file with its count (and "replace in this file"), and a match with the code
// around it, shown replaced when there's something to replace with (and "replace this one").
import { ChevronRight, Lock, Replace, ReplaceAll } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { baseName, dirName, fileKind } from "../../files";
import { preview, shownOf, type Ask, type Match } from "../search-core";
import type { SideProps } from "../types";
import { idOf, type Group, type Row } from "./search-shared";

type Replace = (what: { g: Group; matches: Match[] }[]) => Promise<void>;

export function SearchFileRow({
  g,
  i,
  on,
  shut,
  hidden,
  to,
  replacing,
  go,
  fold,
  replace,
}: Pick<SideProps, "hidden"> & {
  g: Group;
  i: number;
  on: boolean;
  shut: boolean;
  to: string;
  replacing: boolean;
  go: (i: number) => void;
  fold: (key: string) => void;
  replace: Replace;
}) {
  const { t } = useTranslation("codeTools");
  const results = (n: number) => t("search.results", { count: n, n: formatNumber(n) });
  const name = baseName(g.key),
    dir = dirName(g.key),
    { Icon, tint } = fileKind(name);
  return (
    <div
      key={g.key}
      role="treeitem"
      aria-expanded={!shut}
      aria-selected={on}
      className={`cs-row srch-file${on ? " sel" : ""}`}
      title={`${g.key}\n${results(g.matches.length)}`}
      onClick={() => {
        go(i);
        fold(g.key);
      }}
    >
      <ChevronRight className={`cs-chev${shut ? "" : " open"}`} />
      <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
      <span className="cs-label">{name}</span>
      {dir && <small>{dir}</small>}
      {hidden?.(g.key) && (
        <span className="cs-lock" title={t("problems.hiddenTip")}>
          <Lock />
        </span>
      )}
      <span className="srch-end">
        <b>{g.matches.length}</b>
        {!!to && (
          <button
            type="button"
            className="icon-btn"
            disabled={replacing}
            title={t("search.replaceFileTip", { file: name })}
            onClick={(e) => {
              e.stopPropagation();
              replace([{ g, matches: g.matches }]);
            }}
          >
            <ReplaceAll />
          </button>
        )}
      </span>
    </div>
  );
}

export function SearchMatchRow({
  r,
  i,
  on,
  ask,
  to,
  fit,
  replacing,
  go,
  pick,
  replace,
}: {
  r: Row;
  i: number;
  on: boolean;
  ask: Ask;
  to: string;
  fit: number;
  replacing: boolean;
  go: (i: number) => void;
  pick: (r: Row) => void;
  replace: Replace;
}) {
  const { t } = useTranslation("codeTools");
  const m = r.m!,
    next = to ? preview(m, ask, to) : null,
    s = shownOf(m, fit, next?.length || 0),
    was = s.text.slice(s.at, s.at + m.len);
  return (
    <div
      key={idOf(r)}
      role="treeitem"
      aria-selected={on}
      className={`cs-row srch-match${on ? " sel" : ""}`}
      title={t("search.lineTip", { line: m.line })}
      onClick={() => {
        go(i);
        pick(r);
      }}
    >
      <span className="srch-text">
        {s.cut && "…"}
        {s.text.slice(0, s.at)}
        {next != null ? (
          <>
            <del>{was}</del>
            <ins>{next}</ins>
          </>
        ) : (
          <mark>{was}</mark>
        )}
        {s.text.slice(s.at + m.len)}
      </span>
      {!!to && (
        <span className="srch-end">
          <button
            type="button"
            className="icon-btn"
            disabled={replacing}
            title={t("search.replaceOneTip")}
            onClick={(e) => {
              e.stopPropagation();
              go(i);
              replace([{ g: r.g, matches: [m] }]);
            }}
          >
            <Replace />
          </button>
        </span>
      )}
    </div>
  );
}
