// The Source control tab's top bar: the branch (a click opens the branch picker), what's to pull and push (a click
// syncs), Review changes, and the ⋯ menu.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Ellipsis, GitBranch, LoaderCircle, ScanEye } from "lucide-react";
import { under, type Place } from "../git-menu";
import type { GitStatus } from "../git-types";
import type { Rev, Run } from "./common";
import type { Facts } from "./facts";

export function ChangesBar({
  st,
  f,
  busy,
  run,
  rev,
  reviewIt,
  more,
  branchBtn,
  onBranch,
  onMore,
}: {
  st: GitStatus;
  f: Facts;
  busy: string;
  run: Run;
  rev: Rev | null;
  reviewIt: () => Promise<void>;
  /** The ⋯ menu is open. */
  more: boolean;
  branchBtn: RefObject<HTMLButtonElement | null>;
  onBranch: (at: Place) => void;
  /** Opens the ⋯ menu there, or closes it (null). */
  onMore: (at: Place | null) => void;
}) {
  const { t } = useTranslation("codeTools");
  const { syncs, ab, any } = f;
  return (
    <div className="gt-bar">
      <button
        ref={branchBtn}
        type="button"
        className="gt-branch"
        onClick={(e) => onBranch(under(e.currentTarget))}
        title={
          st.detached
            ? t("git.branch.detachedTip", { commit: st.head })
            : st.upstream
              ? st.gone
                ? t("git.branch.goneTip", { branch: st.branch, upstream: st.upstream })
                : t("git.branch.trackingTip", { branch: st.branch, upstream: st.upstream })
              : t("git.branch.unpublishedTip", { branch: st.branch })
        }
      >
        <GitBranch />
        <span>{st.detached ? t("git.branch.detached", { commit: st.head }) : st.branch}</span>
        <ChevronDown className="gt-chev" />
      </button>
      {syncs && (
        <button
          type="button"
          className="gt-abtn"
          disabled={!!busy}
          onClick={() => void run("sync", {}, t("git.doing.syncing"))}
          title={t("git.sync.tip", { upstream: st.upstream })}
        >
          {ab}
        </button>
      )}
      <span className="fill" />
      <button
        type="button"
        className={`icon-btn${rev?.working ? " on" : ""}`}
        disabled={!rev?.working && !any}
        onClick={() => void reviewIt()}
        title={
          rev?.working
            ? t("git.review.stop")
            : !any
              ? t("git.review.noneTip")
              : st.staged.length
                ? t("git.review.stagedTip")
                : t("git.review.allTip")
        }
      >
        {rev?.working ? <LoaderCircle className="spin" /> : <ScanEye />}
      </button>
      <button
        type="button"
        className={`icon-btn${more ? " on" : ""}`}
        title={t("git.moreTip")}
        aria-haspopup="menu"
        onClick={(e) => onMore(more ? null : under(e.currentTarget, true))}
      >
        <Ellipsis />
      </button>
    </div>
  );
}
