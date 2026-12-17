// Source control, in code mode's side bar (the Source control tab, CodeSpace.tsx), as VS Code's Source Control view:
// - At the top, the branch (a click opens the branch picker; beside it what's to pull ↓ and to push ↑) and a ⋯ menu
//   with pull, push, fetch, sync, stash and the branch actions.
// - The message box ("Message"; Ctrl+Enter commits) and the Commit button with its menu (Commit, Commit (Amend),
//   Commit & Push, Commit & Sync). With nothing to commit it offers what's next: "Sync Changes 2↓ 1↑", or "Publish
//   Branch" for a branch the remote doesn't have yet.
// - The files: Merge changes (conflicts), Staged changes and Changes, each folding, with buttons on a row's hover to
//   open the file, throw its changes away (asking first), stage (+) or unstage (−), and the same for the whole group.
//   A click on a row shows what changed. A commit takes what's staged, or every change when nothing is (smart commit).
// - Under them, the history (git-history.tsx): the commit graph, its height dragged at its upper edge and kept.
// - Review changes (ScanEye, in the bar and the commit menu): a model reads what a commit would take and lists what
//   looks wrong, each a way to its line; it can be stopped while it works (server/code/gitdo.ts: review).
// What git does is the server's (server/code/gitdo.ts); what it changes comes back by itself through the folder's
// watcher (gitN), and is read again right after each doing too. What worked is said in a toast, what failed under the
// message box in git's own words.
// Another folder of a project (FolderSection.tsx) shows the same as two parts that fold, under its tree.
import { askConfirm } from "../Ask";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowDownUp,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  CloudUpload,
  Ellipsis,
  FileInput,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  LoaderCircle,
  Minus,
  OctagonX,
  Pencil,
  Plus,
  RefreshCw,
  ScanEye,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import type { GitCommit, GitState } from "../../shared/code";
import { baseName, dirName, fileKind, kept } from "./files";
import { BranchPicker, type PickMode, type Run } from "./git-branches";
import { GitHistory } from "./git-history";
import { Item, Pop, under, type Place } from "./git-menu";
import { gitDo, gitReview, gitStatus, type GitFile, type GitReview, type GitStatus } from "./git-types";
import { commitWanted, gitPrefs, onGitPrefs } from "./git-prefs";
import { formatList } from "../i18n/format";

type Mark = "M" | "A" | "D";
/** How the older parts of the view name a change (what onChange shows). */
const markOf = (x: GitFile["x"]): Mark => (x === "D" ? "D" : x === "A" || x === "U" || x === "R" ? "A" : "M");
/** A change's letter, in words (the keys written out, so the check script sees them). */
const X_KEY: Record<GitFile["x"], string> = {
  M: "git.file.modified",
  A: "git.file.added",
  D: "git.file.deleted",
  R: "git.file.renamed",
  U: "git.file.untracked",
  "!": "git.file.conflict",
};
/** Untracked files that are discarded go to the Recycle Bin on Windows (server/code/gitdo.ts). */
const BIN = /Windows/.test(navigator.userAgent);
/** What's under way while a merge, rebase, cherry-pick or revert is (one whole sentence per kind). */
const DOING_KEY = {
  merge: "git.doing.merge",
  rebase: "git.doing.rebase",
  "cherry-pick": "git.doing.cherryPick",
  revert: "git.doing.revert",
} as const;
const ABORT_KEY = {
  merge: "git.abort.merge",
  rebase: "git.abort.rebase",
  "cherry-pick": "git.abort.cherryPick",
  revert: "git.abort.revert",
} as const;
const ABORT_CONFIRM_KEY = {
  merge: "git.abort.mergeConfirm",
  rebase: "git.abort.rebaseConfirm",
  "cherry-pick": "git.abort.cherryPickConfirm",
  revert: "git.abort.revertConfirm",
} as const;
/** As many files of a group are listed at first. */
const MANY = 300;

/** One part that folds: a head to click, and under it a list as high as its upper edge is dragged. */
function Section({
  id,
  title,
  hint,
  count,
  children,
}: {
  id: string;
  title: string;
  hint?: string;
  count?: number;
  children: ReactNode;
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(() => kept.get(`code-sec-open:${id}`, false));
  const [h, setH] = useState(() => kept.get(`code-sec-h:${id}`, 170));
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget,
      y0 = e.clientY,
      h0 = h,
      room = (el.closest(".cs-side")?.clientHeight || 600) - 220;
    let now = h0;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) => {
      now = Math.max(60, Math.min(Math.max(60, room), h0 - (ev.clientY - y0)));
      setH(now);
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      kept.set(`code-sec-h:${id}`, now);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div className={`cs-sec${open ? " open" : ""}`}>
      <div className="cs-sec-grip" onPointerDown={drag} title={open ? t("git.resizeTip") : undefined} />
      <button
        type="button"
        className="cs-sec-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          kept.set(`code-sec-open:${id}`, !open);
        }}
      >
        <ChevronRight className={`cs-chev${open ? " open" : ""}`} />
        <span>{title}</span>
        {hint && <small>{hint}</small>}
        {!!count && <b>{count}</b>}
      </button>
      {open && (
        <div className="cs-sec-body" style={{ height: h }}>
          {children}
        </div>
      )}
    </div>
  );
}

interface Props {
  root: string;
  git: GitState | null;
  /** A number that changes whenever git's state did (what's shown is read again). */
  gitN: number;
  /** The file that's open (the history can be its own), if one is. */
  file: string | null;
  /** Shows what changed in a file since the last commit. */
  onChange: (path: string, mark: Mark) => void;
  /** Shows what a commit changed in a file. */
  onCommitFile: (file: string, commit: GitCommit) => void;
  /** Opens a file to edit (a changed file's "open" button; without it there is none). */
  onOpen?: (path: string) => void;
  /** Opens a file at a line (what a review found; without it, the file is opened as `onOpen` does). */
  onOpenAt?: (path: string, line: number) => void;
  /** It has the side bar's Source control tab to itself: the whole view, filling the pane. Without it, the two parts
   *  that fold (another folder of a project, under its tree). */
  pane?: boolean;
  /** A short note for the person (a toast): what was committed, pushed, thrown away. */
  say?: (text: string, ok?: boolean) => void;
  /** The folder's files that are open with changes not saved yet (a commit takes them as they are on disk: said). */
  unsaved?: string[];
}

export function GitPanels({
  root,
  git,
  gitN,
  file,
  onChange,
  onCommitFile,
  onOpen,
  onOpenAt,
  pane,
  say,
  unsaved,
}: Props) {
  const { t } = useTranslation("codeTools");
  const [st, setSt] = useState<GitStatus | null>(null);
  const [stErr, setStErr] = useState("");
  /** What's under way ("Pushing"…), what failed (git's words), and what worked when there's no toast to say it. */
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const busyNow = useRef(""),
    at = useRef(root),
    seq = useRef(0);
  at.current = root;
  const look = useCallback(() => {
    const mine = ++seq.current,
      from = root;
    gitStatus(from)
      .then((s) => {
        if (mine === seq.current && at.current === from) {
          setSt(s);
          setStErr("");
        }
      })
      .catch((e) => {
        if (mine === seq.current && at.current === from) setStErr((e as Error).message);
      });
  }, [root]);
  useEffect(() => {
    setSt(null);
    setError("");
    setDone("");
  }, [root]);
  useEffect(look, [look, gitN, git?.repo]);
  const tell = useCallback(
    (text: string) => {
      if (say) say(text, true);
      else setDone(text);
    },
    [say],
  );

  const run: Run = useCallback(
    async (what, body, doing, o) => {
      if (busyNow.current) return t("git.busyError");
      const from = root;
      busyNow.current = doing;
      setBusy(doing);
      setError("");
      setDone("");
      try {
        const r = await gitDo(from, what, body);
        if (r.said) (at.current === from ? tell : (t: string) => say?.(t, true))(r.said);
        return true;
      } catch (e) {
        const m = (e as Error).message;
        if (!o?.unless?.test(m)) {
          if (at.current === from) setError(m);
          else say?.(m);
        }
        return m;
      } finally {
        busyNow.current = "";
        setBusy("");
        if (at.current === from) look();
      }
    },
    [root, say, tell, look, t],
  );

  const top = st?.repo ? (
    <Changes
      root={root}
      st={st}
      look={look}
      onChange={onChange}
      onOpen={onOpen}
      onOpenAt={onOpenAt}
      run={run}
      busy={busy}
      tell={tell}
      unsaved={unsaved}
      error={error}
      setError={setError}
      done={done}
    />
  ) : null;
  const history = (o: { open?: boolean; onFold?: () => void }) =>
    st?.repo ? (
      <GitHistory
        root={root}
        status={st}
        gitN={gitN}
        file={file}
        onChange={onChange}
        onCommitFile={onCommitFile}
        run={run}
        busy={busy}
        {...o}
      />
    ) : null;

  if (!pane) {
    if (!git?.repo || !st?.repo) return null;
    return (
      <>
        <Section
          id="changes"
          title={t("git.sourceControl")}
          hint={st.branch || st.head}
          count={st.staged.length + st.changes.length + st.conflicts.length}
        >
          <div className="gt gt-in">{top}</div>
        </Section>
        <Section id="timeline" title={t("git.history")} hint={st.branch || st.head}>
          <div className="gt gt-in">{history({})}</div>
        </Section>
      </>
    );
  }
  if (!git || (git.repo && !st && !stErr))
    return (
      <div className="cs-note">
        <LoaderCircle className="spin" />
        <span>{t("git.loading")}</span>
      </div>
    );
  if (!git.repo || (st && !st.repo))
    return (
      <div className="gt-none">
        <Trans t={t} i18nKey="git.notRepo" components={{ code: <code /> }} />
      </div>
    );
  if (!st)
    return (
      <div className="cs-note warn">
        <TriangleAlert />
        <span>{stErr}</span>
      </div>
    );
  return <Pane root={root} top={top} history={history} />;
}

/** The tab's layout: the changes, then the history, whose upper edge is dragged (its height is kept) and which folds. */
function Pane({
  root,
  top,
  history,
}: {
  root: string;
  top: ReactNode;
  history: (o: { open?: boolean; onFold?: () => void }) => ReactNode;
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(() => kept.get("code-graph-open", true));
  // A commit asked to be shown (a click on a line's blame note): the history unfolds to show it.
  const wantedN = useRef(0);
  useEffect(
    () =>
      onGitPrefs(() => {
        const w = commitWanted();
        if (w && w.n !== wantedN.current && w.root === root && Date.now() - w.at < 1000) {
          wantedN.current = w.n;
          setOpen(true);
          kept.set("code-graph-open", true);
        }
      }),
    [root],
  );
  const [h, setH] = useState(() => kept.get("code-graph-h", 300));
  const box = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget,
      y0 = e.clientY,
      h0 = h,
      room = (box.current?.clientHeight || 600) - 150;
    let now = h0;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) => {
      now = Math.round(Math.max(90, Math.min(Math.max(90, room), h0 - (ev.clientY - y0))));
      setH(now);
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      kept.set("code-graph-h", now);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div className="gt" ref={box}>
      {top}
      <div className={`gt-hist${open ? " open" : ""}`} style={open ? { height: h } : undefined}>
        <div
          className="gt-grip"
          onPointerDown={drag}
          title={open ? t("git.resizeTip") : undefined}
          onDoubleClick={() => {
            setH(300);
            kept.set("code-graph-h", 300);
          }}
        />
        {history({
          open,
          onFold: () => {
            setOpen(!open);
            kept.set("code-graph-open", !open);
          },
        })}
      </div>
    </div>
  );
}

/** The branch, the message and Commit, and the changed files in their groups. */
function Changes({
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
  const [message, setMessage] = useState(() => kept.get(`code-commit-msg:${root}`, ""));
  const [menu, setMenu] = useState<{ at: Place; which: "more" | "commit" } | null>(null);
  const [pick, setPick] = useState<{ at: Place; mode: PickMode } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null),
    branchBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setMessage(kept.get(`code-commit-msg:${root}`, ""));
  }, [root]);
  // The box is as high as what's written in it, up to a few lines.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(150, el.scrollHeight + 2)}px`;
  }, [message]);
  /** The message is being written by the chat's model (the button in the message box); a second click lets go of it. */
  const [writing, setWriting] = useState(false);
  const writingN = useRef(0);
  const writeIt = async () => {
    if (writing) {
      writingN.current++;
      setWriting(false);
      return;
    }
    const n = ++writingN.current;
    setWriting(true);
    setError("");
    try {
      const r = (await gitDo(root, "message", { model: localStorage.getItem("portal-model") || "" })) as unknown as {
        message: string;
      };
      if (writingN.current === n) {
        write(r.message);
        box.current?.focus();
      }
    } catch (e) {
      if (writingN.current === n) setError(t("git.message.writeError", { error: (e as Error).message }));
    }
    if (writingN.current === n) setWriting(false);
  };
  const write = (text: string) => {
    setMessage(text);
    kept.set(`code-commit-msg:${root}`, text);
    if (error) setError("");
  };
  /** The review of the changes by a model: under way, or what it found (or why it couldn't). */
  const [rev, setRev] = useState<Rev | null>(null);
  const revCtl = useRef<AbortController | null>(null);
  useEffect(() => {
    revCtl.current?.abort();
    revCtl.current = null;
    setRev(null);
  }, [root]);
  useEffect(() => () => revCtl.current?.abort(), []);
  const reviewIt = async () => {
    if (rev?.working) {
      revCtl.current?.abort();
      return;
    }
    const ctl = new AbortController(),
      staged = st.staged.length > 0;
    revCtl.current = ctl;
    setRev({ working: true, staged });
    try {
      const r = await gitReview(root, gitPrefs().reviewModel, ctl.signal);
      if (revCtl.current === ctl) setRev({ working: false, staged: r.staged, r });
    } catch (e) {
      if (revCtl.current === ctl)
        setRev(
          ctl.signal.aborted
            ? { working: false, staged, stopped: true }
            : { working: false, staged, error: (e as Error).message },
        );
    }
  };
  const closeReview = () => {
    revCtl.current?.abort();
    revCtl.current = null;
    setRev(null);
  };

  const any = st.staged.length + st.changes.length + st.conflicts.length > 0;
  const merging = st.doing === "merge";
  const toCommit = any || merging;
  const hasMsg = !!message.trim() || (merging && !!st.mergeMsg);
  const where = st.branch || st.head || "HEAD";
  const canPush = !!st.remotes.length && !st.detached && !st.unborn && !!st.branch;
  const syncs = !!st.upstream && !st.gone && (st.ahead > 0 || st.behind > 0);
  const ab = `${st.behind ? `${st.behind}↓` : ""}${st.ahead && st.behind ? " " : ""}${st.ahead ? `${st.ahead}↑` : ""}`;
  // What's under way, as the button and the busy checks show it.
  const pushing = st.upstream ? t("git.doing.pushing") : t("git.doing.publishing");

  const commit = async (how: "commit" | "amend" | "push" | "sync") => {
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

  const discard = async (list: GitFile[], all: boolean) => {
    const fresh = list.filter((c) => c.x === "U"),
      one = list.length === 1 ? baseName(list[0].path) : "";
    const staged = list.filter((c) => st.staged.some((s) => s.path === c.path)).length;
    const ask = one
      ? fresh.length
        ? BIN
          ? t("git.discard.untrackedBinConfirm", { file: one })
          : t("git.discard.untrackedConfirm", { file: one })
        : staged
          ? t("git.discard.stagedConfirm", { file: one })
          : t("git.discard.oneConfirm", { file: one })
      : [
          t("git.discard.manyConfirm", { count: list.length }),
          ...(fresh.length
            ? [
                BIN
                  ? t("git.discard.manyUntrackedBin", { count: fresh.length })
                  : t("git.discard.manyUntracked", { count: fresh.length }),
              ]
            : []),
          ...(staged ? [t("git.discard.manyStaged")] : []),
        ].join(" ");
    if (
      !(await askConfirm({
        ask,
        ok: fresh.length && one ? t("common:actions.delete") : t("common:ask.discard"),
        danger: true,
      }))
    )
      return;
    const ok = await run(
      "discard",
      { ...(all ? { all: true } : { paths: list.map((c) => c.path) }), untracked: fresh.map((c) => c.path) },
      t("git.doing.discarding"),
    );
    if (ok === true)
      tell(
        one
          ? fresh.length
            ? t("git.discard.deletedToast", { file: one })
            : t("git.discard.oneToast", { file: one })
          : t("git.discard.manyToast", { count: list.length }),
      );
  };
  const stage = (list: GitFile[] | "all") =>
    run("stage", list === "all" ? { all: true } : { paths: list.map((c) => c.path) }, t("git.doing.staging"));
  const unstage = (list: GitFile[] | "all") =>
    run(
      "unstage",
      list === "all" ? { all: true } : { paths: list.flatMap((c) => (c.from ? [c.path, c.from] : [c.path])) },
      t("git.doing.unstaging"),
    );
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
      <div className="gt-bar">
        <button
          ref={branchBtn}
          type="button"
          className="gt-branch"
          onClick={(e) => setPick({ at: under(e.currentTarget), mode: "switch" })}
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
          onClick={(e) => setMenu(more ? null : { at: under(e.currentTarget, true), which: "more" })}
        >
          <Ellipsis />
        </button>
      </div>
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
            onClick={(e) => setMenu(commitMenu ? null : { at: under(e.currentTarget, true), which: "commit" })}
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
      {rev && (
        <Review
          rev={rev}
          onAgain={() => void reviewIt()}
          onClose={closeReview}
          onGo={(f) => (onOpenAt ? onOpenAt(f.file, f.line) : onOpen?.(f.file))}
        />
      )}
      <div className="gt-changes">
        {st.conflicts.length > 0 && (
          <Group
            id="merge"
            title={t("git.group.merge")}
            list={st.conflicts}
            busy={busy}
            onChange={onChange}
            onOpen={onOpen}
            tools={
              <button
                type="button"
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.stageConflictsTip")}
                onClick={() => void stage(st.conflicts)}
              >
                <Plus />
              </button>
            }
            acts={(c) => (
              <button
                type="button"
                tabIndex={-1}
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.stageConflictTip")}
                onClick={() => void stage([c])}
              >
                <Plus />
              </button>
            )}
            onKey={(c, k) => {
              if (k === " ") void stage([c]);
            }}
          />
        )}
        {st.staged.length > 0 && (
          <Group
            id="staged"
            title={t("git.group.staged")}
            list={st.staged}
            busy={busy}
            onChange={onChange}
            onOpen={onOpen}
            tools={
              <button
                type="button"
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.unstageAllTip")}
                onClick={() => void unstage("all")}
              >
                <Minus />
              </button>
            }
            acts={(c) => (
              <button
                type="button"
                tabIndex={-1}
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.unstageTip")}
                onClick={() => void unstage([c])}
              >
                <Minus />
              </button>
            )}
            onKey={(c, k) => {
              if (k === " ") void unstage([c]);
            }}
          />
        )}
        {st.changes.length > 0 && (
          <Group
            id="changes"
            title={t("git.group.changes")}
            list={st.changes}
            busy={busy}
            onChange={onChange}
            onOpen={onOpen}
            tools={
              <>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={!!busy}
                  title={t("git.group.discardAllTip")}
                  onClick={() => void discard(st.changes, true)}
                >
                  <Undo2 />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={!!busy}
                  title={t("git.group.stageAllTip")}
                  onClick={() => void stage("all")}
                >
                  <Plus />
                </button>
              </>
            }
            acts={(c) => (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  className="icon-btn"
                  disabled={!!busy}
                  title={c.x === "U" ? t("git.group.deleteTip") : t("git.group.discardTip")}
                  onClick={() => void discard([c], false)}
                >
                  <Undo2 />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  className="icon-btn"
                  disabled={!!busy}
                  title={t("git.group.stageTip")}
                  onClick={() => void stage([c])}
                >
                  <Plus />
                </button>
              </>
            )}
            onKey={(c, k) => {
              if (k === " ") void stage([c]);
              else if (k === "Delete") void discard([c], false);
            }}
          />
        )}
        {!any && (
          <div className="cs-note">
            <span>{st.unborn ? t("git.noFiles") : t("git.noChanges")}</span>
          </div>
        )}
      </div>

      {menu && more && (
        <Pop at={menu.at} onClose={close} label={t("git.moreTip")}>
          <Item
            icon={ArrowDownToLine}
            label={t("git.pull.label")}
            hint={st.behind ? `${st.behind}↓` : ""}
            disabled={!st.upstream || st.gone || !!busy}
            title={st.upstream ? t("git.pull.tip", { upstream: st.upstream }) : t("git.pull.noUpstreamTip")}
            onClick={() => {
              close();
              void run("pull", {}, t("git.doing.pulling"));
            }}
          />
          <Item
            icon={ArrowUpFromLine}
            label={st.upstream && !st.gone ? t("git.push.label") : t("git.publish.label")}
            hint={st.ahead ? `${st.ahead}↑` : ""}
            disabled={!canPush || !!busy}
            title={
              !canPush
                ? st.remotes.length
                  ? t("git.push.noBranchTip")
                  : t("git.push.noRemoteTip")
                : st.upstream
                  ? t("git.push.tip", { upstream: st.upstream })
                  : t("git.publish.remoteTip", { branch: st.branch })
            }
            onClick={() => {
              close();
              void run("push", {}, pushing);
            }}
          />
          <Item
            icon={CloudDownload}
            label={t("git.fetch.label")}
            disabled={!st.remotes.length || !!busy}
            title={t("git.fetch.tip")}
            onClick={() => {
              close();
              void run("fetch", {}, t("git.doing.fetching"));
            }}
          />
          <Item
            icon={ArrowDownUp}
            label={t("git.sync.menu")}
            disabled={!canPush || !!busy}
            title={t("git.sync.menuTip")}
            onClick={() => {
              close();
              void run("sync", {}, t("git.doing.syncing"));
            }}
          />
          <hr />
          <Item
            icon={Archive}
            label={t("git.stash.label")}
            disabled={!any || st.unborn || !!busy}
            title={t("git.stash.tip")}
            onClick={() => {
              close();
              void run("stash", { message: message.trim().split("\n")[0] }, t("git.doing.stashing"));
            }}
          />
          <Item
            icon={ArchiveRestore}
            label={t("git.pop.label")}
            hint={st.stashes ? String(st.stashes) : ""}
            disabled={!st.stashes || !!busy}
            title={st.stashes ? t("git.pop.tip") : t("git.pop.noneTip")}
            onClick={() => {
              close();
              void run("pop", {}, t("git.doing.popping"));
            }}
          />
          <hr />
          <Item
            icon={GitBranch}
            label={t("git.branch.switch")}
            disabled={!!busy}
            onClick={() => picker("switch", branchBtn.current)}
          />
          <Item
            icon={GitBranchPlus}
            label={t("git.branch.create")}
            disabled={!!busy || st.unborn}
            title={st.unborn ? t("git.branch.createUnbornTip") : t("git.branch.createTip", { ref: where })}
            onClick={() => picker("name", branchBtn.current)}
          />
          <Item
            icon={Pencil}
            label={t("git.branch.rename")}
            disabled={!!busy || st.detached}
            onClick={() => picker("rename", branchBtn.current)}
          />
          <Item
            icon={GitMerge}
            label={t("git.branch.merge")}
            disabled={!!busy || st.unborn || !!st.doing}
            onClick={() => picker("merge", branchBtn.current)}
          />
          <Item
            icon={Trash2}
            label={t("git.branch.delete")}
            disabled={!!busy}
            onClick={() => picker("delete", branchBtn.current)}
          />
          {st.doing && (
            <>
              <hr />
              <Item
                icon={OctagonX}
                label={t(ABORT_KEY[st.doing])}
                disabled={!!busy}
                onClick={() => {
                  close();
                  abort();
                }}
              />
            </>
          )}
          <hr />
          <Item
            icon={RefreshCw}
            label={t("common:actions.refresh")}
            onClick={() => {
              close();
              look();
            }}
          />
        </Pop>
      )}
      {menu && commitMenu && (
        <Pop at={menu.at} onClose={close} label={t("git.commit.moreTip")}>
          <Item
            icon={Check}
            label={t("git.commit.label")}
            hint="Ctrl+Enter"
            disabled={!toCommit || !hasMsg}
            title={t("git.commit.menuTip")}
            onClick={() => {
              close();
              void commit("commit");
            }}
          />
          <Item
            icon={Pencil}
            label={t("git.commit.amend")}
            disabled={st.unborn}
            title={t("git.commit.amendTip")}
            onClick={() => {
              close();
              void commit("amend");
            }}
          />
          <Item
            icon={ArrowUpFromLine}
            label={t("git.commit.push")}
            disabled={!toCommit || !hasMsg || !canPush}
            onClick={() => {
              close();
              void commit("push");
            }}
          />
          <Item
            icon={ArrowDownUp}
            label={t("git.commit.sync")}
            disabled={!toCommit || !hasMsg || !canPush}
            onClick={() => {
              close();
              void commit("sync");
            }}
          />
          <hr />
          <Item
            icon={ScanEye}
            label={rev?.working ? t("git.review.stop") : t("git.review.label")}
            disabled={!rev?.working && !any}
            title={rev?.working ? undefined : t("git.review.menuTip")}
            onClick={() => {
              close();
              void reviewIt();
            }}
          />
        </Pop>
      )}
      {pick && (
        <BranchPicker root={root} status={st} at={pick.at} mode={pick.mode} onClose={() => setPick(null)} run={run} />
      )}
    </>
  );
}

interface Rev {
  working: boolean;
  staged: boolean;
  r?: GitReview;
  error?: string;
  stopped?: boolean;
}
/** How serious a finding is: its word and its tooltip (keys written out). */
const SEV = { high: "git.review.high", medium: "git.review.medium", low: "git.review.low" } as const;
const SEV_TIP = { high: "git.review.highTip", medium: "git.review.mediumTip", low: "git.review.lowTip" } as const;

/** What a review found, under the message box: a head (what was reviewed, with which model; Stop while it works,
 *  Review again and Close after), then a row per finding (how serious, the file and line, what's wrong), each a way to
 *  its line, and notes on what the model wasn't shown. */
function Review({
  rev,
  onAgain,
  onClose,
  onGo,
}: {
  rev: Rev;
  onAgain: () => void;
  onClose: () => void;
  onGo: (f: { file: string; line: number }) => void;
}) {
  const { t } = useTranslation("codeTools");
  const { r } = rev;
  const known = new Set(r?.files || []);
  const what = rev.staged ? t("git.review.staged") : t("git.review.all");
  const left = r ? formatList(r.left.slice(0, 4).map(baseName), "unit") + (r.left.length > 4 ? ", …" : "") : "";
  return (
    <div className="gt-review" role="region" aria-label={t("git.review.title")}>
      <div className="gt-ghead gt-rhead">
        <span className="gt-rtitle">
          {rev.working ? <LoaderCircle className="spin" /> : <ScanEye />}
          <span>{t("git.review.title")}</span>
        </span>
        <small title={r ? t("git.review.filesTip", { count: r.files.length, model: r.model }) : undefined}>
          {rev.working
            ? rev.staged
              ? t("git.review.readingStaged")
              : t("git.review.readingAll")
            : r
              ? rev.staged
                ? t("git.review.stagedWithModel", { model: r.model })
                : t("git.review.allWithModel", { model: r.model })
              : what}
        </small>
        <span className="gt-tools">
          {rev.working ? (
            <button type="button" className="icon-btn" title={t("git.review.stop")} onClick={onClose}>
              <Square />
            </button>
          ) : (
            <button type="button" className="icon-btn" title={t("git.review.againTip")} onClick={onAgain}>
              <RefreshCw />
            </button>
          )}
          {!rev.working && (
            <button type="button" className="icon-btn" title={t("git.review.closeTip")} onClick={onClose}>
              <X />
            </button>
          )}
        </span>
        {r?.findings && (
          <b className="gt-count" title={t("git.review.findings", { count: r.findings.length })}>
            {r.findings.length}
          </b>
        )}
      </div>
      <div className="gt-rbody">
        {rev.working && (
          <div className="gt-say">
            <span>{t("git.review.wait")}</span>
          </div>
        )}
        {rev.error && (
          <div className="gt-say warn" role="alert">
            <TriangleAlert />
            <span>{rev.error}</span>
          </div>
        )}
        {rev.stopped && (
          <div className="gt-say">
            <span>{t("git.review.stopped")}</span>
          </div>
        )}
        {r?.findings?.map((f, i) => {
          const can = known.has(f.file);
          return (
            <div
              key={i}
              role="button"
              tabIndex={can ? 0 : -1}
              aria-disabled={!can}
              className={`gt-rf${can ? "" : " off"}`}
              title={
                can
                  ? f.line
                    ? t("git.review.atLine", { file: f.file, line: f.line })
                    : f.file
                  : f.file
                    ? t("git.review.unknownFile", { file: f.file })
                    : t("git.review.noFile")
              }
              onClick={() => {
                if (can) onGo(f);
              }}
              onKeyDown={(e) => {
                if (can && e.key === "Enter") onGo(f);
              }}
            >
              <span className={`gt-sev ${f.severity}`} title={t(SEV_TIP[f.severity])}>
                {t(SEV[f.severity])}
              </span>
              <span className="gt-rwhere">
                {baseName(f.file) || "?"}
                {f.line ? `:${f.line}` : ""}
              </span>
              <span className="gt-rissue">{f.issue}</span>
            </div>
          );
        })}
        {r?.findings && !r.findings.length && (
          <div className="gt-say">
            <Check />
            <span>{t("git.review.clean", { count: r.files.length })}</span>
          </div>
        )}
        {r && !r.findings && (
          <>
            <div className="gt-say warn">
              <TriangleAlert />
              <span>{t("git.review.unreadable")}</span>
            </div>
            <pre className="gt-rsaid">{r.said || t("git.review.empty")}</pre>
          </>
        )}
        {r && r.left.length > 0 && (
          <div className="gt-say">
            <TriangleAlert />
            <span>{t("git.review.leftOut", { count: r.left.length, files: left })}</span>
          </div>
        )}
        {r && !r.left.length && r.cutChars > 0 && (
          <div className="gt-say">
            <TriangleAlert />
            <span>{t("git.review.cut")}</span>
          </div>
        )}
        {r && r.keptAway > 0 && (
          <div className="gt-say">
            <span>{t("git.review.keptAway", { count: r.keptAway })}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** A group of changed files that folds (Merge changes, Staged changes, Changes): its head with buttons for all of
 *  them, then a row per file with its own buttons on hover. */
function Group({
  id,
  title,
  list,
  busy,
  tools,
  acts,
  onKey,
  onChange,
  onOpen,
}: {
  id: string;
  title: string;
  list: GitFile[];
  busy: string;
  tools: ReactNode;
  acts: (c: GitFile) => ReactNode;
  onKey: (c: GitFile, key: string) => void;
  onChange: Props["onChange"];
  onOpen?: Props["onOpen"];
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(() => kept.get(`code-gt-open:${id}`, true));
  const [shown, setShown] = useState(MANY);
  return (
    <div className="gt-group">
      <div className="gt-ghead">
        <button
          type="button"
          className="gt-fold"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            kept.set(`code-gt-open:${id}`, !open);
          }}
          title={open ? t("git.group.collapseTip") : t("git.group.expandTip")}
        >
          <ChevronRight className={`cs-chev${open ? " open" : ""}`} />
          <span>{title}</span>
        </button>
        <span className="gt-acts">{tools}</span>
        <b className="gt-count">{list.length}</b>
      </div>
      {open &&
        list.slice(0, shown).map((c) => {
          const { Icon, tint } = fileKind(baseName(c.path)),
            gone = c.x === "D";
          return (
            <div
              key={c.path}
              role="button"
              tabIndex={0}
              className={`cs-row gt-f git-${markOf(c.x)} gt-x-${c.x === "!" ? "c" : c.x}`}
              title={`${c.path}\n${c.from ? t("git.file.renamedFrom", { from: c.from }) : t(X_KEY[c.x])}`}
              onClick={() => onChange(c.path, markOf(c.x))}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter") onChange(c.path, markOf(c.x));
                else if ((e.key === " " || e.key === "Delete") && !busy) {
                  e.preventDefault();
                  onKey(c, e.key);
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const rows = [
                      ...(e.currentTarget.closest(".gt-changes")?.querySelectorAll<HTMLElement>(".gt-f") || []),
                    ],
                    i = rows.indexOf(e.currentTarget);
                  rows[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
                }
              }}
            >
              <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
              <span className="cs-label">{baseName(c.path)}</span>
              <small>{dirName(c.path)}</small>
              <span className="gt-acts" onClick={(e) => e.stopPropagation()}>
                {onOpen && !gone && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="icon-btn"
                    title={t("git.group.openTip")}
                    onClick={() => onOpen(c.path)}
                  >
                    <FileInput />
                  </button>
                )}
                {acts(c)}
              </span>
              <b className="cs-git" title={t(X_KEY[c.x])}>
                {c.x}
              </b>
            </div>
          );
        })}
      {open && list.length > shown && (
        <button
          type="button"
          className="link-btn cs-older"
          title={t("git.group.hiddenTip")}
          onClick={() => setShown(list.length)}
        >
          {t("git.group.showMore", { count: list.length - shown })}
        </button>
      )}
    </div>
  );
}
