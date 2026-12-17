// The Source control tab: reads git's state for the folder, runs what's asked of git (one doing at a time), and lays
// out the changes and the history: the whole pane, or two parts that fold under another folder's tree.
import { useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { gitDo, gitStatus, type GitStatus } from "../git-types";
import { Changes } from "./Changes";
import type { GitPanelsProps as Props, Run } from "./common";
import { GitHistory } from "./history/GitHistory";
import { Pane } from "./Pane";
import { Section } from "./Section";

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
