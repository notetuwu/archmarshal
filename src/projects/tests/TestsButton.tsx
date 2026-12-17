// The tests' button in the project's head, once it has a test command: the last run (it opens to what it printed),
// Run or Stop, and the way to the settings.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlaskConical, LoaderCircle, Play, Settings, Square, TriangleAlert } from "lucide-react";
import type { ProjectTests } from "../../../shared/tests";
import { post } from "../../api";
import { useAway } from "../useAway";
import { reloadTests, runTests, useTests } from "./store";
import { failed, wordsOf } from "./words";
import { TestRunLine } from "./TestRunLine";

/** In the project's head, once it has a test command: the last run (it opens to what it printed), Run or Stop, and the
 *  way to the settings. `show`: opened from outside (the palette's command), a new number each time. */
export function TestsButton({
  project,
  tests,
  show,
  onSettings,
}: {
  project: string;
  tests: ProjectTests;
  show: number;
  onSettings: () => void;
}) {
  const { t } = useTranslation("projects");
  const s = useTests(project);
  const [open, setOpen] = useState(false);
  const [trouble, setTrouble] = useState("");
  useEffect(() => {
    if (show) setOpen(true);
  }, [show]);
  const el = useAway(open, () => setOpen(false));
  const last = s?.running || s?.last || null,
    running = !!s?.running;
  const run = () => {
    setTrouble("");
    runTests(project).catch((e) => setTrouble((e as Error).message));
  };
  const stop = () => {
    post(`/api/projects/${project}/tests/stop`, {}).finally(() => reloadTests(project));
  };
  const said = running ? t("tests.button.runningStatus") : last ? wordsOf(last) : t("tests.button.notRun");
  return (
    <div className="menu-wrap pj-head-more" ref={el}>
      <button
        type="button"
        className={`icon-btn pj-tests-btn${open ? " on" : ""}${last && !running ? (last.state === "passed" ? " ok" : failed(last) || last.state === "error" ? " warn" : "") : ""}`}
        title={t("tests.button.tip", { status: said })}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {running ? <LoaderCircle className="spin" /> : <FlaskConical />}
      </button>
      {open && (
        <div className="menu down pj-pop right pj-tests-pop" role="dialog" aria-label={t("tests.button.aria")}>
          <div className="menu-head">
            <span>{t("tests.button.title")}</span>
            <small title={tests.command}>{tests.command}</small>
          </div>
          {last ? (
            <TestRunLine key={last.id} run={last} open={failed(last)} />
          ) : (
            <p className="pj-tests-none">{t("tests.button.notRun")}</p>
          )}
          {trouble && (
            <p className="pj-tests-none warn">
              <TriangleAlert /> {trouble}
            </p>
          )}
          <div className="pj-tests-foot">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setOpen(false);
                onSettings();
              }}
            >
              <Settings /> {t("tests.button.settings")}
            </button>
            <span className="fill" />
            {running ? (
              <button type="button" className="btn small" onClick={stop}>
                <Square /> {t("common:actions.stop")}
              </button>
            ) : (
              <button
                type="button"
                className="btn small primary"
                title={t("tests.button.runTip", { command: tests.command })}
                onClick={run}
              >
                <Play /> {t("tests.button.run")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
