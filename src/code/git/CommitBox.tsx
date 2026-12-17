// The message box and the Commit button with its menu, then what's said under them: a merge under way (with a way to
// abort it), files not saved yet, what failed in git's words, what worked. With nothing to commit the button offers
// what's next: Sync Changes, or Publish Branch.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  CloudUpload,
  GitMerge,
  LoaderCircle,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { baseName } from "../files";
import { under, type Place } from "../git-menu";
import type { GitStatus } from "../git-types";
import { ABORT_KEY, DOING_KEY, type Run } from "./common";
import type { CommitHow } from "./CommitMenu";
import type { Facts } from "./facts";
import type { useCommitMessage } from "./useCommitMessage";

export function CommitBox({
  st,
  f,
  msg,
  busy,
  run,
  commit,
  abort,
  unsaved,
  error,
  setError,
  done,
  commitMenu,
  onMenu,
}: {
  st: GitStatus;
  f: Facts;
  msg: ReturnType<typeof useCommitMessage>;
  busy: string;
  run: Run;
  commit: (how: CommitHow) => Promise<void>;
  abort: () => void;
  unsaved?: string[];
  error: string;
  setError: (t: string) => void;
  done: string;
  /** The commit menu is open. */
  commitMenu: boolean;
  /** Opens the commit menu there, or closes it (null). */
  onMenu: (at: Place | null) => void;
}) {
  const { t } = useTranslation("codeTools");
  const { box, message, write, writing, writeIt } = msg;
  const { merging, toCommit, hasMsg, where, syncs, ab, canPush } = f;
  const main = (): { label: string; icon: ReactNode; title: string; go?: () => void } => {
    const spin = <LoaderCircle className="spin" />;
    if (busy) return { label: busy, icon: spin, title: busy };
    if (toCommit)
      return {
        label: t("git.commit.label"),
        icon: <Check />,
        go: () => void commit("commit"),
        title: !hasMsg
          ? t("git.commit.noMessageTip")
          : st.conflicts.length
            ? t("git.commit.conflictsTip")
            : st.staged.length
              ? t("git.commit.stagedTip", { count: st.staged.length, branch: where })
              : merging && !st.changes.length
                ? t("git.commit.mergeTip", { branch: where })
                : t("git.commit.allTip", { count: st.changes.length, branch: where }),
      };
    if (syncs)
      return {
        label: t("git.sync.label", { counts: ab }),
        icon: <ArrowDownUp />,
        go: () => void run("sync", {}, t("git.doing.syncing")),
        title: t("git.sync.tip", { upstream: st.upstream }),
      };
    if (canPush && !st.upstream)
      return {
        label: t("git.publish.label"),
        icon: <CloudUpload />,
        go: () => void run("push", {}, t("git.doing.publishing")),
        title: t("git.publish.tip", {
          branch: st.branch,
          remote: st.remotes.includes("origin") ? "origin" : st.remotes[0],
        }),
      };
    return { label: t("git.commit.label"), icon: <Check />, title: t("git.commit.nothingTip") };
  };
  const m = main();
  const notSaved = (unsaved || []).filter((p) => [...st.staged, ...st.changes].some((c) => c.path === p));
  return (
    <div className="gt-top">
      <div className="gt-msg-wrap">
        <textarea
          ref={box}
          className="gt-msg"
          rows={1}
          value={message}
          spellCheck
          placeholder={merging && st.mergeMsg ? st.mergeMsg.split("\n")[0] : t("git.message.placeholder")}
          aria-label={t("git.message.aria")}
          title={t("git.message.tip")}
          readOnly={busy === t("git.doing.committing") || busy === t("git.doing.amending")}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (toCommit) void commit("commit");
            }
          }}
        />
        <button
          type="button"
          className={`icon-btn gt-write${writing ? " on" : ""}`}
          disabled={!writing && (!!busy || !toCommit)}
          onClick={() => void writeIt()}
          title={
            writing ? t("git.message.stopTip") : toCommit ? t("git.message.writeTip") : t("git.message.nothingTip")
          }
        >
          {writing ? <LoaderCircle className="spin" /> : <Sparkles />}
        </button>
      </div>
      <div className="gt-split">
        <button
          type="button"
          className="btn primary small gt-commit"
          disabled={!m.go || !!busy || (toCommit && (!hasMsg || st.conflicts.length > 0))}
          title={m.title}
          onClick={m.go}
        >
          {m.icon}
          <span>{m.label}</span>
        </button>
        <button
          type="button"
          className={`btn primary small gt-commit-more${commitMenu ? " on" : ""}`}
          disabled={!!busy}
          aria-haspopup="menu"
          title={t("git.commit.moreTip")}
          onClick={(e) => onMenu(commitMenu ? null : under(e.currentTarget, true))}
        >
          <ChevronDown />
        </button>
      </div>
      {st.doing && (
        <div className="gt-say warn" role="status">
          <GitMerge />
          <span>
            {st.doing === "merge"
              ? st.conflicts.length
                ? t("git.doing.mergeConflicts", { count: st.conflicts.length })
                : t("git.doing.mergeResolved")
              : t(DOING_KEY[st.doing])}{" "}
            <button type="button" className="link-btn" disabled={!!busy} onClick={abort}>
              {t(ABORT_KEY[st.doing])}
            </button>
          </span>
        </div>
      )}
      {notSaved.length > 0 && (
        <div className="gt-say">
          <TriangleAlert />
          <span>
            {notSaved.length === 1
              ? t("git.unsavedOne", { file: baseName(notSaved[0]) })
              : t("git.unsavedMany", { count: notSaved.length })}
          </span>
        </div>
      )}
      {error && !(st.doing && /stopped at conflicts/.test(error)) && (
        <div className="gt-say warn" role="alert">
          <TriangleAlert />
          <span>{error}</span>
          <button
            type="button"
            className="icon-btn gt-x"
            title={t("common:actions.dismiss")}
            onClick={() => setError("")}
          >
            <X />
          </button>
        </div>
      )}
      {done && !error && (
        <div className="gt-say" role="status">
          <Check />
          <span>{done}</span>
        </div>
      )}
    </div>
  );
}
