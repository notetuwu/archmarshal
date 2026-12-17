// One row of the Problems tab's list: a file with its count, or a problem with its mark, message, source and place.
import { ChevronRight, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { baseName, dirName, fileKind } from "../../files";
import type { Problem } from "../../lsp";
import type { SideProps } from "../types";
import { SEV, sevOf, type Row } from "./problem-rows";

export function ProblemRow({
  r,
  sel,
  active,
  hidden,
  setSel,
  fold,
  go,
}: Pick<SideProps, "active" | "hidden"> & {
  r: Row;
  sel: string;
  setSel: (id: string) => void;
  fold: (id: string) => void;
  go: (p: Problem) => void;
}) {
  const { t } = useTranslation("codeTools");
  const on = r.id === sel ? " sel" : "";
  if (r.t === "file") {
    const { Icon, tint } = fileKind(r.path),
      dir = dirName(r.path);
    return (
      <div
        key={r.id}
        role="treeitem"
        aria-expanded={r.open}
        className={`cs-row pb-file${r.path === active ? " on" : ""}${on}`}
        title={`${r.path}\n${[t("problems.fileProblems", { count: r.n, n: formatNumber(r.n) }), ...(r.errors ? [t("problems.errors", { count: r.errors, n: formatNumber(r.errors) })] : [])].join(", ")}`}
        onClick={() => {
          setSel(r.id);
          fold(r.id);
        }}
      >
        <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
        <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
        <span className="cs-label">
          {baseName(r.path)}
          {dir && <small> {dir}</small>}
        </span>
        {hidden?.(r.path) && (
          <span className="cs-lock" title={t("problems.hiddenTip")}>
            <Lock />
          </span>
        )}
        <b className="pb-n">{formatNumber(r.n)}</b>
      </div>
    );
  }
  const p = r.p,
    s = SEV[sevOf(p)],
    first = p.message.split("\n")[0];
  return (
    <div
      key={r.id}
      role="treeitem"
      className={`cs-row pb-item${on}`}
      title={`${t(s.name)}: ${p.message}${p.source ? `\n${p.source}` : ""}\n${p.path}:${p.line}:${p.col}${p.open ? "" : `\n${t("problems.fromDisk")}`}`}
      onClick={() => {
        setSel(r.id);
        go(p);
      }}
    >
      <i className="cs-guide" />
      <s.Icon className={`cs-ico pb-${sevOf(p)}`} aria-label={t(s.name)} />
      <span className="cs-label pb-msg">{first}</span>
      <small>
        {p.source && <span className="pb-src">{p.source}</span>}
        <span className="pb-at">
          {p.line}:{p.col}
        </span>
      </small>
    </div>
  );
}
