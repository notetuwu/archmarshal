// What a test run says on its line, in words, and whether it failed.
import i18n from "i18next";
import { TEST_MINUTES, type TestRun } from "../../../shared/tests";
import { howLong } from "../../code/StepsDiff";

const MIN = (run: TestRun) => Math.round((run.ms || 0) / 60_000) || TEST_MINUTES;
/** What a run says on its line. */
export function wordsOf(run: TestRun) {
  const took = run.ms != null ? howLong(run.ms) : "";
  switch (run.state) {
    case "running":
      return i18n.t("projects:tests.run.running");
    case "passed":
      return took ? i18n.t("projects:tests.run.passedTook", { took }) : i18n.t("projects:tests.run.passed");
    case "failed":
      return took ? i18n.t("projects:tests.run.failedTook", { took }) : i18n.t("projects:tests.run.failed");
    case "timeout":
      return i18n.t("projects:tests.run.timeout", { count: MIN(run) });
    case "stopped":
      return i18n.t("projects:tests.run.stopped");
    case "replaced":
      return i18n.t("projects:tests.run.replaced");
    default:
      return i18n.t("projects:tests.run.error");
  }
}
export const failed = (run: TestRun) => run.state === "failed" || run.state === "timeout";
