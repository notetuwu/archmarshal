// A change to a file as a card: line by line, numbered where it's known, coloured as code, folded when long.
import { useMemo, useState } from "react";
import { FilePlus, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../../shared/code";
import { diffLines, foldSame, langOf, type DiffRow } from "../StepsDiff";
import { canThumb, FileThumb } from "../FileThumb";
import { useColours } from "./useColours";

/** A change is folded past this many lines. */
const MOST_ROWS = 80;
type Numbered = { r: DiffRow; no: string };
/** A change to a file as a card: the file's name and how much went in and out at the top, then line by line, what
 *  went in green with a plus, what went out red with a minus, a few lines around each for the place. The lines are
 *  numbered when it's known where the change is (the first change of an edit, a file written whole); several changes
 *  of one edit come one under the other. */
export function StepsChange({
  step,
  open,
  root,
}: {
  step: CodeStep;
  open?: (file: string, line?: number, diff?: boolean, root?: string) => void;
  root?: string | null;
}) {
  const { t } = useTranslation("code");
  const colour = useColours(langOf(step.file));
  const hunks = useMemo(
    () =>
      (step.changes || []).map((c, at): Numbered[] => {
        const lines = diffLines(c.old, c.new),
          first = lines.findIndex((l) => l.kind !== "same");
        // Where the hunk's first line is in the file: a new file starts at 1, an edit's first changed line is `line`.
        const start = at > 0 ? 0 : !c.old ? 1 : step.line ? Math.max(1, step.line - Math.max(0, first)) : 0;
        let o = start,
          n = start;
        return foldSame(lines).map((r) => {
          if (r.kind === "skip") {
            o += r.count;
            n += r.count;
            return { r, no: "" };
          }
          if (r.kind === "del") return { r, no: start ? String(o++) : "" };
          if (r.kind === "add") return { r, no: start ? String(n++) : "" };
          o++;
          return { r, no: start ? String(n++) : "" };
        });
      }),
    [step.changes, step.line],
  );
  const total = hunks.reduce((n, h) => n + h.length, 0);
  const [all, setAll] = useState(false);
  let left = all || total <= MOST_ROWS + 20 ? Infinity : MOST_ROWS;
  const row = ({ r, no }: Numbered, i: number) =>
    r.kind === "skip" ? (
      <div key={i} className="steps-dl skip">
        <span className="steps-no" />
        <span className="steps-sign" />
        <span>{t("stepsCode.unchanged", { count: r.count })}</span>
      </div>
    ) : (
      <div key={i} className={`steps-dl ${r.kind}`}>
        <span className="steps-no">{no}</span>
        <span className="steps-sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</span>
        <code>{r.text ? colour(r.text) : " "}</code>
      </div>
    );
  const Icon = step.kind === "write" ? FilePlus : Pencil;
  return (
    <div className="steps-card steps-diff">
      <div className="steps-card-head">
        <Icon />
        {step.file && open ? (
          <button
            type="button"
            className="steps-card-name"
            title={t("stepsCode.fileTip", { file: step.file })}
            onClick={() => open(step.file!, step.line, true, (step as { root?: string }).root)}
          >
            {step.file}
          </button>
        ) : (
          <span className="steps-card-name">{step.file || t("stepsCode.change")}</span>
        )}
        {step.added || step.removed ? (
          <span className="steps-delta">
            {!!step.added && <b className="add">+{step.added}</b>}
            {!!step.removed && <b className="del">−{step.removed}</b>}
          </span>
        ) : null}
      </div>
      {root && step.file && canThumb(step.file) && step.status === "done" && (
        <div className="steps-thumb">
          <FileThumb root={root} path={step.file} v={step.ms} onClick={open ? () => open(step.file!) : undefined} />
        </div>
      )}
      <div className="steps-diff-in">
        {hunks.map((h, at) => {
          if (left <= 0) return null;
          const rows = h.slice(0, left);
          left -= rows.length;
          return (
            <div key={at} className={`steps-hunk${h.some((x) => x.no) ? " nums" : ""}`}>
              {rows.map(row)}
            </div>
          );
        })}
      </div>
      {total > MOST_ROWS + 20 && (
        <button type="button" className="steps-all" onClick={() => setAll((a) => !a)}>
          {all ? t("stepsCode.showLess") : t("stepsCode.showAll", { count: total })}
        </button>
      )}
    </div>
  );
}
