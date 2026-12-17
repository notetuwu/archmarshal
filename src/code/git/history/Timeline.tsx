// The open file's own history in the Source control tab (the timeline), instead of the repository's graph.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GitCommitHorizontal, LoaderCircle, PencilLine } from "lucide-react";
import type { GitLog } from "../../../../shared/code";
import { ago } from "../../../api";
import { formatDateTime } from "../../../i18n/format";
import { getLog } from "../../files";
import type { Mark } from "../common";
import type { HistoryProps } from "./common";

/** The open file's own history: the commits that changed it (a click shows what one changed in it). */
export function Timeline({
  root,
  file,
  gitN,
  changed,
  onChange,
  onCommitFile,
  again,
}: {
  root: string;
  file: string;
  gitN: number;
  changed?: string;
  onChange: HistoryProps["onChange"];
  onCommitFile: HistoryProps["onCommitFile"];
  again: React.MutableRefObject<(() => void) | null>;
}) {
  const { t } = useTranslation("codeTools");
  const [log, setLog] = useState<GitLog | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [n, setN] = useState(0);
  const seq = useRef(0);
  again.current = () => setN((x) => x + 1);
  useEffect(() => {
    const mine = ++seq.current;
    setError("");
    getLog(root, file)
      .then((l) => {
        if (mine === seq.current) setLog(l);
      })
      .catch((e) => {
        if (mine === seq.current) {
          setLog(null);
          setError((e as Error).message);
        }
      });
  }, [root, file, gitN, n]);
  useEffect(() => {
    setLog(null);
  }, [root, file]);
  const older = () => {
    if (!log || more) return;
    setMore(true);
    const mine = seq.current;
    getLog(root, file, log.commits.length)
      .then((l) => {
        if (mine === seq.current) setLog({ ...l, commits: [...log.commits, ...l.commits] });
      })
      .catch(() => {
        /* stays as it is */
      })
      .finally(() => setMore(false));
  };
  const mark: Mark | undefined =
    changed === "D" ? "D" : changed === "A" || changed === "U" ? "A" : changed ? "M" : undefined;
  if (error)
    return (
      <div className="cs-note warn">
        <span>{error}</span>
      </div>
    );
  if (!log)
    return (
      <div className="cs-note">
        <LoaderCircle className="spin" />
        <span>{t("history.loading")}</span>
      </div>
    );
  return (
    <>
      {mark && mark !== "D" && (
        <div
          role="button"
          tabIndex={0}
          className="cs-row cs-commit"
          onClick={() => onChange(file, mark)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onChange(file, mark);
          }}
        >
          <PencilLine className="cs-ico" />
          <span className="cs-label">{t("history.uncommitted")}</span>
          <small>{t("history.now")}</small>
        </div>
      )}
      {!log.commits.length && !mark && (
        <div className="cs-note">
          <span>{t("history.fileNoCommits")}</span>
        </div>
      )}
      {log.commits.map((c) => (
        <div
          key={c.id}
          role="button"
          tabIndex={0}
          className="cs-row cs-commit"
          title={`${c.subject}\n${c.author}, ${formatDateTime(c.at)} (${c.short})`}
          onClick={() => onCommitFile(file, c)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onCommitFile(file, c);
          }}
        >
          <GitCommitHorizontal className="cs-ico" />
          <span className="cs-label">{c.subject || t("history.noMessage")}</span>
          <small>
            {c.author} · {ago(c.at)}
          </small>
        </div>
      ))}
      {log.more && (
        <button type="button" className="link-btn cs-older" disabled={more} onClick={older}>
          {more ? t("history.loadingShort") : t("history.showOlder")}
        </button>
      )}
    </>
  );
}
