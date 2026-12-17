// One test run as a step of the trail: how it went, opening to the command and what it printed, and, when they failed,
// the way to send the end of that to the chat.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp, Check, ChevronRight, FlaskConical, LoaderCircle, TriangleAlert } from "lucide-react";
import { failureText, type TestRun } from "../../../shared/tests";
import { api } from "../../api";
import { StepsOutput } from "../../code/StepsCode";
import { failed, wordsOf } from "./words";
import "../tests.css";

/** A run's line: how it went, opening to the command and what it printed. `onSend`: when they failed, the way to send
 *  the end of that to the chat. */
export function TestRunLine({
  run,
  open: openFirst = false,
  onSend,
}: {
  run: TestRun;
  open?: boolean;
  onSend?: (text: string) => void;
}) {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(openFirst);
  const [full, setFull] = useState<TestRun | null>(null);
  const [sending, setSending] = useState(false);
  const running = run.state === "running";
  useEffect(() => {
    if (openFirst) setOpen(true);
  }, [openFirst]);
  // What it printed is fetched when it's opened, and again while it runs.
  useEffect(() => {
    if (!open) return;
    let over = false,
      t = 0;
    const get = () =>
      api<TestRun>(`/api/projects/${run.project}/tests/${run.id}`).then(
        (r) => {
          if (!over) {
            setFull(r);
            if (r.state === "running") t = window.setTimeout(get, 1200);
          }
        },
        () => {},
      );
    get();
    return () => {
      over = true;
      clearTimeout(t);
    };
  }, [open, run.id, run.project, run.state]);
  const send = async () => {
    if (!onSend || sending) return;
    setSending(true);
    try {
      onSend(
        failureText(
          full?.id === run.id && full.output != null
            ? full
            : await api<TestRun>(`/api/projects/${run.project}/tests/${run.id}`),
        ),
      );
    } catch {
      /* not kept any more */
    }
    setSending(false);
  };
  // (The server's own note, when it has one, is shown as it comes, as a sentence.)
  const said = run.state === "error" || run.note ? run.note || "" : "";
  const note = run.auto
    ? t("tests.run.auto", { n: run.auto.n, of: run.auto.of })
    : run.limit
      ? t("tests.run.limit", { count: run.limit })
      : said
        ? `${said[0].toUpperCase() + said.slice(1)}.`
        : "";
  const bad = failed(run) || run.state === "error";
  return (
    <div className="trail steps-trail pj-tests-line">
      <div
        className={`trail-step steps-step k-run ${running ? "running now" : bad ? "error" : run.state === "passed" ? "done passed" : "done"}`}
      >
        <span className="trail-dot">
          {running ? (
            <LoaderCircle className="spin" />
          ) : bad ? (
            <TriangleAlert />
          ) : run.state === "passed" ? (
            <Check />
          ) : (
            <FlaskConical />
          )}
        </span>
        <div className="trail-body steps-body">
          <div className={`steps-line can${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)}>
            <button
              type="button"
              className="steps-head"
              aria-expanded={open}
              title={open ? t("tests.run.collapseTip") : t("tests.run.expandTip")}
              onClick={(e) => {
                e.stopPropagation();
                setOpen((o) => !o);
              }}
            >
              {running ? <span className="dots">{wordsOf(run)}</span> : wordsOf(run)}
            </button>
            <span className="steps-fill" />
            {onSend && failed(run) && !run.auto && (
              <button
                type="button"
                className="steps-btn quiet pj-tests-send"
                disabled={sending}
                title={t("tests.run.sendTip")}
                onClick={(e) => {
                  e.stopPropagation();
                  void send();
                }}
              >
                <ArrowUp /> {t("tests.run.send")}
              </button>
            )}
            <ChevronRight className="steps-chev" aria-hidden="true" />
          </div>
          {note && <small className="pj-tests-note">{note}</small>}
          {open && (
            <div className="steps-fold open">
              <div className="steps-more">
                <StepsOutput
                  title={run.by === "hand" ? t("tests.run.byHand") : t("tests.run.afterTurn")}
                  kind="run"
                  command={run.command}
                  output={full?.id === run.id ? full.output || "" : ""}
                  live={running || full?.id !== run.id}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
