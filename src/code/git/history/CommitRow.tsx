// A commit's row in the graph (its lanes, the subject, the refs on it, incoming or outgoing, who and when, ⋯), and
// under an unfolded one, its files (a click shows what the commit changed in one).
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownToLine, ArrowUpFromLine, Ellipsis, LoaderCircle } from "lucide-react";
import type { GitCommit } from "../../../../shared/code";
import { ago } from "../../../api";
import { baseName, dirName, fileKind } from "../../files";
import type { Row } from "../../git-graph";
import { under, type Place } from "../../git-menu";
import type { GitCommitFiles } from "../../git-types";
import { Chips, Lines, Through } from "./lanes";

export function CommitRow({
  row,
  isIn,
  isOut,
  on,
  flash,
  upstream,
  list,
  onUnfold,
  onPoint,
  onLeave,
  onMenu,
}: {
  row: Row;
  /** Still to pull, or to push. */
  isIn: boolean;
  isOut: boolean;
  /** Unfolded. */
  on: boolean;
  /** Lit up for a moment (found). */
  flash: boolean;
  upstream: string;
  list: RefObject<HTMLDivElement | null>;
  onUnfold: () => void;
  onPoint: (el: HTMLElement) => void;
  onLeave: () => void;
  onMenu: (at: Place) => void;
}) {
  const { t } = useTranslation("codeTools");
  const c = row.c;
  return (
    <div
      data-id={c.id}
      role="button"
      tabIndex={0}
      aria-expanded={on}
      className={`gt-c${on ? " on" : ""}${flash ? " flash" : ""}${isIn ? " in" : ""}${c.head ? " head" : ""}`}
      onClick={() => onUnfold()}
      onMouseEnter={(e) => onPoint(e.currentTarget)}
      onMouseLeave={onLeave}
      onContextMenu={(e) => {
        e.preventDefault();
        onLeave();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onUnfold();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const all = [...(list.current?.querySelectorAll<HTMLElement>(".gt-c") || [])],
            i = all.indexOf(e.currentTarget);
          all[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
        } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
          e.preventDefault();
          onMenu(under(e.currentTarget));
        }
      }}
    >
      <Lines row={row} incoming={isIn} outgoing={isOut} />
      <span className="gt-subj">{c.subject || t("history.noMessage")}</span>
      <Chips c={c} upstream={upstream} />
      {(isIn || isOut) && (
        <span
          className={`gt-flow ${isIn ? "in" : "out"}`}
          title={
            isIn ? t("history.incomingTip", { upstream: upstream }) : t("history.outgoingTip", { upstream: upstream })
          }
        >
          {isIn ? <ArrowDownToLine /> : <ArrowUpFromLine />}
        </span>
      )}
      <small>
        {c.author} · {ago(c.at)}
      </small>
      <button
        type="button"
        tabIndex={-1}
        className="icon-btn gt-more"
        title={t("history.moreTip")}
        onClick={(e) => {
          e.stopPropagation();
          onLeave();
          onMenu(under(e.currentTarget, true));
        }}
      >
        <Ellipsis />
      </button>
    </div>
  );
}

/** An unfolded commit's files, beside the lanes that go on (or a note while they're read, or that there are none). */
export function CommitFiles({
  row,
  info,
  onCommitFile,
  asCommit,
}: {
  row: Row;
  info: GitCommitFiles | null;
  onCommitFile: (file: string, commit: GitCommit) => void;
  asCommit: () => GitCommit;
}) {
  const { t } = useTranslation("codeTools");
  const c = row.c;
  if (info?.id !== c.id)
    return (
      <div key={`${c.id}:wait`} className="gt-c gt-cf note">
        <Through row={row} />
        <LoaderCircle className="cs-ico spin" />
        <span className="cs-label">{t("history.loadingShort")}</span>
      </div>
    );
  return (
    <>
      {info.changes.map((ch) => {
        const { Icon, tint } = fileKind(baseName(ch.path));
        return (
          <div
            key={`${c.id}:${ch.path}`}
            role="button"
            tabIndex={0}
            className={`gt-c gt-cf git-${ch.git}`}
            title={ch.path}
            onClick={() => onCommitFile(ch.path, asCommit())}
            onKeyDown={(e) => {
              if (e.key === "Enter") onCommitFile(ch.path, asCommit());
            }}
          >
            <Through row={row} />
            <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
            <span className="cs-label">{baseName(ch.path)}</span>
            <small>{dirName(ch.path)}</small>
            <b className="cs-git">{ch.git}</b>
          </div>
        );
      })}
      {!info.changes.length && (
        <div key={`${c.id}:none`} className="gt-c gt-cf note">
          <Through row={row} />
          <span className="cs-label">{info.merge ? t("history.mergeNoFiles") : t("history.noFiles")}</span>
        </div>
      )}
    </>
  );
}
