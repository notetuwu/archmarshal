// The head of the history: its name (and fold), what it shows, and its buttons: all branches or the current one,
// find the current commit, fetch, pull, push, refresh, and the open file's own history instead (the timeline).
import type { MutableRefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  CloudDownload,
  Crosshair,
  FileClock,
  GitFork,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { baseName, kept } from "../../files";
import type { HistoryProps } from "./common";

export function HistoryHead({
  p,
  fileMode,
  all,
  setAll,
  own,
  setOwn,
  locate,
  again,
}: {
  p: HistoryProps;
  /** It shows the open file's own history. */
  fileMode: boolean;
  all: boolean;
  setAll: (all: boolean) => void;
  own: boolean;
  setOwn: (own: boolean) => void;
  locate: MutableRefObject<(() => void) | null>;
  again: MutableRefObject<(() => void) | null>;
}) {
  const { t } = useTranslation("codeTools");
  const { status, file, busy, run } = p;
  return (
    <div className={`gt-head gt-hhead${p.onFold ? " folds" : ""}`}>
      {p.onFold ? (
        <button
          type="button"
          className="gt-fold"
          aria-expanded={p.open}
          onClick={p.onFold}
          title={p.open ? t("history.collapseTip") : t("history.expandTip")}
        >
          <ChevronRight className={`cs-chev${p.open ? " open" : ""}`} />
          <span>{fileMode ? t("history.timeline") : t("history.graph")}</span>
        </button>
      ) : (
        <span>{fileMode ? t("history.timeline") : t("history.graph")}</span>
      )}
      <small
        title={
          fileMode
            ? file!
            : all
              ? t("history.allTip")
              : status.upstream
                ? t("history.branchAndUpstream", { branch: status.branch || "HEAD", upstream: status.upstream })
                : status.branch || "HEAD"
        }
      >
        {fileMode ? baseName(file!) : all ? t("history.all") : status.branch || "HEAD"}
      </small>
      <span className="gt-tools">
        {!fileMode && (
          <button
            type="button"
            className={`icon-btn${all ? " on" : ""}`}
            onClick={() => {
              setAll(!all);
              kept.set("code-graph-all", !all);
            }}
            title={all ? t("history.currentOnlyTip") : t("history.showAllTip")}
          >
            <GitFork />
          </button>
        )}
        {!fileMode && (
          <button type="button" className="icon-btn" onClick={() => locate.current?.()} title={t("history.locateTip")}>
            <Crosshair />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          disabled={!!busy || !status.remotes.length}
          onClick={() => run("fetch", {}, t("git.doing.fetching"))}
          title={status.remotes.length ? t("git.fetch.label") : t("git.push.noRemoteTip")}
        >
          {busy === t("git.doing.fetching") ? <LoaderCircle className="spin" /> : <CloudDownload />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!!busy || !status.upstream}
          onClick={() => run("pull", {}, t("git.doing.pulling"))}
          title={status.upstream ? t("git.pull.tip", { upstream: status.upstream }) : t("git.pull.noUpstreamTip")}
        >
          {busy === t("git.doing.pulling") ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!!busy || !status.remotes.length || status.detached || status.unborn}
          onClick={() => run("push", {}, status.upstream ? t("git.doing.pushing") : t("git.doing.publishing"))}
          title={
            !status.upstream
              ? status.branch
                ? t("git.publish.remoteTip", { branch: status.branch })
                : t("git.publish.label")
              : t("git.push.tip", { upstream: status.upstream })
          }
        >
          {busy === t("git.doing.pushing") || busy === t("git.doing.publishing") ? (
            <LoaderCircle className="spin" />
          ) : (
            <ArrowUpFromLine />
          )}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => again.current?.()}
          title={t("common:actions.refresh")}
        >
          <RefreshCw />
        </button>
        <button
          type="button"
          className={`icon-btn${fileMode ? " on" : ""}`}
          disabled={!file}
          onClick={() => {
            setOwn(!own);
            kept.set("code-graph-file", !own);
          }}
          title={
            !file
              ? t("history.fileNoneTip")
              : fileMode
                ? t("history.repoTip")
                : t("history.fileTip", { file: baseName(file) })
          }
        >
          <FileClock />
        </button>
      </span>
    </div>
  );
}
