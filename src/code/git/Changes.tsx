// The top of the Source control tab: the branch, the message and Commit, a review's findings, and the changed files
// in their groups, with the ⋯ and commit menus and the branch picker. What commit and abort do is here.
import { askConfirm } from "../../Ask";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { under, type Place } from "../git-menu";
import type { GitStatus } from "../git-types";
import { BranchPicker } from "./branches/BranchPicker";
import { ChangeGroups } from "./ChangeGroups";
import { ChangesBar } from "./ChangesBar";
import { CommitBox } from "./CommitBox";
import { CommitMenu, type CommitHow } from "./CommitMenu";
import { ABORT_CONFIRM_KEY, type GitPanelsProps as Props, type PickMode, type Run } from "./common";
import { changesFacts } from "./facts";
import { MoreMenu } from "./MoreMenu";
import { Review } from "./Review";
import { useCommitMessage } from "./useCommitMessage";
import { useReview } from "./useReview";

/** The branch, the message and Commit, and the changed files in their groups. */
export function Changes({
  root,
  st,
  look,
  onChange,
  onOpen,
  onOpenAt,
  run,
  busy,
  tell,
  unsaved,
  error,
  setError,
  done,
}: {
  root: string;
  st: GitStatus;
  look: () => void;
  onChange: Props["onChange"];
  onOpen?: Props["onOpen"];
  onOpenAt?: Props["onOpenAt"];
  run: Run;
  busy: string;
  tell: (t: string) => void;
  unsaved?: string[];
  error: string;
  setError: (t: string) => void;
  done: string;
}) {
  const { t } = useTranslation("codeTools");
  const [menu, setMenu] = useState<{ at: Place; which: "more" | "commit" } | null>(null);
  const [pick, setPick] = useState<{ at: Place; mode: PickMode } | null>(null);
  const branchBtn = useRef<HTMLButtonElement>(null);
  const msg = useCommitMessage(root, error, setError);
  const { message, write, box } = msg;
  const { rev, reviewIt, closeReview } = useReview(root, st);
  const f = changesFacts(st, message);
  const { hasMsg } = f;
  // What's under way, as the button and the busy checks show it.
  const pushing = st.upstream ? t("git.doing.pushing") : t("git.doing.publishing");

  const commit = async (how: CommitHow) => {
    if (busy) return;
    const amend = how === "amend";
    if (!amend && !hasMsg) {
      box.current?.focus();
      setError(t("git.commit.noMessageError"));
      return;
    }
    if (!amend && st.conflicts.length) {
      setError(t("git.commit.conflictsError", { count: st.conflicts.length }));
      return;
    }
    if (
      amend &&
      st.upstream &&
      !st.gone &&
      st.ahead === 0 &&
      !(await askConfirm({
        ask: t("git.commit.amendPushedConfirm", { upstream: st.upstream }),
        ok: t("git.commit.amendOk"),
        danger: true,
      }))
    )
      return;
    const ok = await run("commit", { message, amend }, amend ? t("git.doing.amending") : t("git.doing.committing"));
    if (ok !== true) return;
    write("");
    if (how === "push") await run("push", {}, pushing);
    if (how === "sync") await run("sync", {}, t("git.doing.syncing"));
  };
  const abort = async () => {
    if (st.doing && (await askConfirm({ ask: t(ABORT_CONFIRM_KEY[st.doing]), ok: t("git.abort.ok"), danger: true })))
      void run("abort", {}, t("git.doing.aborting"));
  };

  const more = menu?.which === "more",
    commitMenu = menu?.which === "commit";
  const close = () => setMenu(null);
  const picker = (mode: PickMode, el?: Element | null) => {
    close();
    setPick({ at: el ? under(el) : menu?.at || { x: 40, y: 80 }, mode });
  };
  return (
    <>
      <ChangesBar
        st={st}
        f={f}
        busy={busy}
        run={run}
        rev={rev}
        reviewIt={reviewIt}
        more={more}
        branchBtn={branchBtn}
        onBranch={(at) => setPick({ at, mode: "switch" })}
        onMore={(at) => setMenu(at ? { at, which: "more" } : null)}
      />
      <CommitBox
        st={st}
        f={f}
        msg={msg}
        busy={busy}
        run={run}
        commit={commit}
        abort={abort}
        unsaved={unsaved}
        error={error}
        setError={setError}
        done={done}
        commitMenu={commitMenu}
        onMenu={(at) => setMenu(at ? { at, which: "commit" } : null)}
      />
      {rev && (
        <Review
          rev={rev}
          onAgain={() => void reviewIt()}
          onClose={closeReview}
          onGo={(f) => (onOpenAt ? onOpenAt(f.file, f.line) : onOpen?.(f.file))}
        />
      )}
      <ChangeGroups st={st} any={f.any} busy={busy} run={run} tell={tell} onChange={onChange} onOpen={onOpen} />
      {menu && more && (
        <MoreMenu
          at={menu.at}
          close={close}
          st={st}
          f={f}
          busy={busy}
          run={run}
          message={message}
          pushing={pushing}
          picker={picker}
          branchBtn={branchBtn}
          abort={abort}
          look={look}
        />
      )}
      {menu && commitMenu && (
        <CommitMenu at={menu.at} close={close} st={st} f={f} commit={commit} rev={rev} reviewIt={reviewIt} />
      )}
      {pick && (
        <BranchPicker root={root} status={st} at={pick.at} mode={pick.mode} onClose={() => setPick(null)} run={run} />
      )}
    </>
  );
}
