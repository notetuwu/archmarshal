// A run of steps said in one line, for a folded trail.
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../../shared/code";
import { currentLanguage } from "../../i18n";

/** A run of steps in a line: "Read 13 files, edited 2 files (+120 −31), ran 6 commands". */
export function StepsSummary({ steps }: { steps: CodeStep[] }) {
  const { t } = useTranslation("code");
  const things = steps.filter((s) => s.kind !== "todo"),
    of = (...kinds: CodeStep["kind"][]) => things.filter((s) => kinds.includes(s.kind)).length;
  const edits = things.filter((s) => s.kind === "edit" || s.kind === "write"),
    files = new Set(edits.map((s) => s.file || s.id)).size;
  const added = edits.reduce((n, s) => n + (s.added || 0), 0),
    removed = edits.reduce((n, s) => n + (s.removed || 0), 0);
  const failed = things.filter((s) => s.status === "error" || s.status === "denied").length;
  const list: ReactNode[] = [];
  // (Each part is a phrase that can go mid-sentence; the first is given a capital.)
  const say = (n: number, words: string, extra?: ReactNode) => {
    if (n)
      list.push(
        <span key={words}>
          {list.length ? `, ${words}` : words.charAt(0).toLocaleUpperCase(currentLanguage()) + words.slice(1)}
          {extra}
        </span>,
      );
  };
  say(of("read"), t("stepsCode.summary.read", { count: of("read") }));
  say(
    files,
    t("stepsCode.summary.edited", { count: files }),
    added || removed ? (
      <>
        {" "}
        <span className="steps-delta">
          {!!added && <b className="add">+{added}</b>}
          {!!removed && <b className="del">−{removed}</b>}
        </span>
      </>
    ) : null,
  );
  say(of("run"), t("stepsCode.summary.ran", { count: of("run") }));
  say(of("search"), t("stepsCode.summary.searched", { count: of("search") }));
  say(of("web"), t("stepsCode.summary.opened", { count: of("web") }));
  say(of("agent"), t("stepsCode.summary.helpers", { count: of("agent") }));
  say(of("question"), t("stepsCode.summary.asked", { count: of("question") }));
  say(of("plan"), t("stepsCode.summary.planned", { count: of("plan") }));
  say(of("other"), t("stepsCode.summary.other", { count: of("other") }));
  if (!things.length) return <>{t("stepsCode.summary.todoOnly")}</>;
  return (
    <>
      {list}
      {failed ? <span className="steps-failed">, {t("stepsCode.summary.failed", { count: failed })}</span> : null}
    </>
  );
}
