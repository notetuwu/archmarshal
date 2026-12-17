// Code mode: one thing the Claude Code harness did in an answer, as a step of the trail (Trail.tsx) that opens to show
// what it did. The head row (its words, the file, the delta, a picture, a chat) and the fold below it.
import { useContext } from "react";
import {
  Ban,
  MessageSquare,
  ChevronRight,
  Image as ImageIcon,
  LoaderCircle,
  ShieldQuestion,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../../shared/code";
import { howLong, nameOf } from "../StepsDiff";
import { StepsHost } from "../StepsHost";
import { Projects } from "../../projects/runs";
import { ICONS, changed, shotOf } from "./step-kinds";
import { StepMore } from "./StepMore";
import { ShotThumb } from "./ShotThumb";
import { useOtherChat } from "./useOtherChat";
import { useStepFold } from "./useStepFold";

/** One step. `fresh`: it arrived while the answer is being written (it slides in). It opens by itself while it asks
 *  to be allowed, and shuts again once that's answered. */
export function StepsCode({ step: s, fresh }: { step: CodeStep; fresh: boolean }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  const projects = useContext(Projects);
  const other = useOtherChat(s);
  const question = s.kind === "question";
  const asking = s.status === "asking",
    running = s.status === "running",
    failed = s.status === "error",
    denied = s.status === "denied";
  const now = asking || running,
    approving = asking && !question;
  const has =
    approving ||
    changed(s) ||
    !!s.command ||
    !!s.output ||
    !!s.todos?.length ||
    !!s.questions?.length ||
    !!s.plan ||
    !!shotOf(s) ||
    ((failed || denied) && !!s.note);
  const { open, made, wide, toggle, self } = useStepFold(approving);

  // The file's name is a chip of its own, so the words lose it: "Edited src/app.ts" is "Edited" and the chip.
  const short = s.file ? nameOf(s.file) : "";
  let words = s.label;
  if (s.file)
    for (const f of [s.file, s.file.replace(/\//g, "\\"), short])
      if (words.includes(f)) {
        words = words.replace(f, "").replace(/\s+/g, " ").trim();
        break;
      }
  if (other && words.includes(other.title))
    words = words
      .replace(other.title, "")
      .replace(/[:\s]+$/, "")
      .trim();
  // A step that took a picture of the page is known by the picture, not by the tool that took it.
  const Icon = shotOf(s) ? ImageIcon : ICONS[s.kind] || Wrench;
  const said = running ? <span className="dots">{words}</span> : words;
  return (
    <div
      ref={self}
      className={`trail-step steps-step k-${s.kind} ${s.status}${now ? " now" : ""}${failed ? " error" : ""}${fresh ? " fresh" : ""}`}
    >
      <span className="trail-dot">
        {running ? (
          <LoaderCircle className="spin" />
        ) : failed && s.kind !== "run" ? (
          <TriangleAlert />
        ) : denied ? (
          <Ban />
        ) : asking && !question ? (
          <ShieldQuestion />
        ) : (
          <Icon />
        )}
      </span>
      <div className="trail-body steps-body">
        <div className={`steps-line${has ? " can" : ""}${wide ? " open" : ""}`} onClick={has ? toggle : undefined}>
          {has ? (
            <button
              type="button"
              className="steps-head"
              aria-expanded={open}
              title={open ? t("stepsCode.collapseTip") : t("stepsCode.expandTip")}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
            >
              {said}
            </button>
          ) : (
            <span className="steps-head">{said}</span>
          )}
          {s.file &&
            (host.open ? (
              <button
                type="button"
                className="steps-file"
                title={
                  s.line
                    ? t("stepsCode.fileLineTip", { file: s.file, line: s.line })
                    : t("stepsCode.fileTip", { file: s.file })
                }
                onClick={(e) => {
                  e.stopPropagation();
                  host.open!(s.file!, s.line, changed(s), (s as { root?: string }).root);
                }}
              >
                {short}
              </button>
            ) : (
              <span className="steps-file" title={s.file}>
                {short}
              </span>
            ))}
          {s.added || s.removed ? (
            <span className="steps-delta">
              {!!s.added && <b className="add">+{s.added}</b>}
              {!!s.removed && <b className="del">−{s.removed}</b>}
            </span>
          ) : null}
          {shotOf(s) && host.chatId && <ShotThumb chatId={host.chatId} name={shotOf(s)} all={host.shots} />}
          {other && (
            <button
              type="button"
              className="steps-file steps-chat"
              title={t("stepsCode.chatTip", { title: other.title })}
              onClick={(e) => {
                e.stopPropagation();
                projects.openChat(other.id);
              }}
            >
              <MessageSquare />
              {other.title}
            </button>
          )}
          {asking && <span className="steps-chip wait">{t("stepsCode.waiting")}</span>}
          {denied && s.kind !== "plan" && (
            <span className="steps-chip">
              {question ? t("stepsCode.skipped") : s.circled ? t("stepsCode.notRun") : t("stepsCode.denied")}
            </span>
          )}
          {s.note && !asking && (!denied || s.circled) && (
            <small className="steps-note-in" title={s.note}>
              {s.note}
            </small>
          )}
          <span className="steps-fill" />
          {s.ms != null && !now && <small className="steps-ms">{howLong(s.ms)}</small>}
          {has && <ChevronRight className="steps-chev" aria-hidden="true" />}
        </div>
        {made && (
          <div className={`steps-fold${wide ? " open" : ""}`}>
            <div className="steps-more">
              <StepMore s={s} approving={approving} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
