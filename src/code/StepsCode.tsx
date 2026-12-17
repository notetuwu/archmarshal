// Code mode: one thing the Claude Code harness did in an answer, as a step of the trail (Trail.tsx) that opens to show
// what it did: the command and what came back, the change to a file line by line, the to-do list, the question asked.
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Ban,
  Bot,
  Map as MapIcon,
  MessageSquare,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  FilePlus,
  FileText,
  Globe,
  Image as ImageIcon,
  ListChecks,
  LoaderCircle,
  Pencil,
  Search,
  ShieldQuestion,
  Terminal,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../shared/code";
import { currentLanguage } from "../i18n";
import type { Part } from "../../shared/types";
import { useCopy, type Node } from "../CodeBlock";
import { Approval, ApprovalPlan, PlanText } from "./Approval";
import { StepsAnswers } from "./StepsAsk";
import { cleanOutput, diffLines, foldSame, howLong, langOf, nameOf, type DiffRow } from "./StepsDiff";
import { StepsHost } from "./StepsHost";
import { canThumb, FileThumb } from "./FileThumb";
import { Projects } from "../projects/runs";
import { StepShot } from "../loop/LoopParts";
import { openShotGallery } from "../PictureView";
import { shotUrl } from "../loop/loop";

/** The picture a browser step took of the page (its name; see loop/LoopParts.tsx), when it took one. */
const shotOf = (s: CodeStep) => (s as { shot?: string }).shot || "";

const ICONS: Record<CodeStep["kind"], typeof Terminal> = {
  run: Terminal,
  read: FileText,
  edit: Pencil,
  write: FilePlus,
  search: Search,
  todo: ListChecks,
  web: Globe,
  agent: Bot,
  question: CircleHelp,
  plan: MapIcon,
  other: Wrench,
};
const isCode = (p: Part): p is CodeStep => p.type === "code";
const changed = (s: CodeStep) => (s.kind === "edit" || s.kind === "write") && !!s.changes?.length;
/** A step that must stay in sight however the trail is folded: it waits for the person, or it didn't work. */
export const stepStays = (s: CodeStep) => s.status === "asking" || s.status === "error" || s.status === "denied";

/** The highlighter of code blocks (highlight.ts), for the lines of a change: fetched when the first change is shown. */
let lowlight: typeof import("../highlight").lowlight | null = null;
let loading: Promise<unknown> | null = null;
const load = () =>
  (loading ||= import("../highlight").then(
    (m) => {
      lowlight = m.lowlight;
    },
    () => {
      loading = null;
    },
  ));
const draw = (nodes: Node[]): ReactNode =>
  nodes.map((n, i) => {
    if (n.type === "text") return n.value;
    if (n.type !== "element") return null;
    const cls = n.properties?.className;
    return (
      <span key={i} className={Array.isArray(cls) ? cls.join(" ") : undefined}>
        {draw(n.children || [])}
      </span>
    );
  });
/** Colours one line of code. (A line by itself: something that spans lines, a long comment, is coloured as code.) */
function useColours(lang: string) {
  const [ready, setReady] = useState(!!lowlight);
  useEffect(() => {
    let here = true;
    if (!ready && lang)
      load().then(() => {
        if (here && lowlight) setReady(true);
      });
    return () => {
      here = false;
    };
  }, [ready, lang]);
  return useCallback(
    (line: string): ReactNode => {
      if (!ready || !lowlight || !lang || line.length > 2000 || !lowlight.registered(lang)) return line;
      try {
        return draw(lowlight.highlight(lang, line).children as Node[]);
      } catch {
        return line;
      }
    },
    [ready, lang],
  );
}

/** One step. `fresh`: it arrived while the answer is being written (it slides in). It opens by itself while it asks
 *  to be allowed, and shuts again once that's answered. */
export function StepsCode({ step: s, fresh }: { step: CodeStep; fresh: boolean }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  // A step that started another chat of the project, or sent it a message: that chat, to click on.
  // (The step doesn't say which chat by its id yet: it's the chat of this one's project whose title its words name.)
  const projects = useContext(Projects),
    mine = host.chatId ? projects.byChat.get(host.chatId)?.project : undefined;
  const other =
    projects.byChat.get((s as { chat?: string }).chat || "") ||
    (mine && /chat_(start|send|read)$/.test(s.tool)
      ? [...projects.byChat.values()]
          .filter((c) => c.project === mine && c.id !== host.chatId && c.title && s.label.includes(c.title))
          .sort((a, b) => b.title.length - a.title.length)[0]
      : undefined);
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
  const [open, setOpen] = useState(approving);
  const byHand = useRef(false);
  useEffect(() => {
    if (approving) setOpen(true);
    else if (!byHand.current) setOpen(false);
  }, [approving]);
  // What it unfolds is made when first opened, and then grows open (and shut) smoothly.
  const [made, setMade] = useState(open),
    [wide, setWide] = useState(open);
  useEffect(() => {
    if (!open) return setWide(false);
    setMade(true);
    const frame = requestAnimationFrame(() => setWide(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const toggle = () => {
    byHand.current = true;
    setOpen((o) => !o);
  };
  // A step that waits for the person's OK is brought to them: scrolled to when it starts waiting, and again once its
  // card has grown open — the chat's own scroll to the end happens while the card is still folded shut, so the Deny
  // and Allow would otherwise sit below what is shown (and a question, docked at the chat's end, is scrolled to twice
  // the same way). Where it already shows in full, the view is left alone.
  const self = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!approving) return;
    const el = self.current,
      log = el?.closest<HTMLElement>(".chat-log");
    if (!el || !log || !el.offsetHeight) return;
    const go = () => {
      const seen = el.getBoundingClientRect(),
        view = log.getBoundingClientRect();
      if (seen.top >= view.top && seen.bottom <= view.bottom) return;
      el.scrollIntoView({
        block: "center",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    };
    go();
    // The card grows open over a short transition: right after it starts the step is still a head row, which can read
    // as "in sight" while the card grows below it unseen. Look once more after the growing has settled.
    const again = setTimeout(go, 350);
    return () => clearTimeout(again);
  }, [approving, wide]);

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
              <More s={s} approving={approving} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The picture a step took, small beside its words; a click shows it large, with the chat's other pictures to click
 *  through. (It doesn't fold the step: it has its own business.) */
function ShotThumb({ chatId, name, all }: { chatId: string; name: string; all?: { name: string; of?: string }[] }) {
  const { t } = useTranslation("code");
  const [bad, setBad] = useState(false);
  if (bad) return null;
  return (
    <button
      type="button"
      className="steps-shot-btn"
      title={t("stepsCode.shotTip")}
      onClick={(e) => {
        e.stopPropagation();
        openShotGallery(chatId, all, name);
      }}
    >
      <img
        src={shotUrl(chatId, name)}
        alt={t("stepsCode.shotAlt")}
        loading="lazy"
        draggable={false}
        onError={() => setBad(true)}
      />
    </button>
  );
}

/** What a step shows when opened. One that waits to be allowed shows it inside the card that asks. */
function More({ s, approving }: { s: CodeStep; approving: boolean }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  const names: Partial<Record<CodeStep["kind"], string>> = {
    run: t("stepsCode.card.run"),
    search: t("stepsCode.card.search"),
    read: t("stepsCode.card.read"),
    web: t("stepsCode.card.web"),
    agent: t("stepsCode.card.agent"),
  };
  const what =
    s.kind === "question" ? (
      <StepsAnswers step={s} />
    ) : s.kind === "todo" && s.todos?.length ? (
      <StepsChecklist todos={s.todos} />
    ) : changed(s) ? (
      <>
        <StepsChange step={s} open={host.open} root={host.folder} />
        {s.status === "error" && s.output && <StepsOutput title={t("stepsCode.card.output")} output={s.output} />}
      </>
    ) : s.command || s.output ? (
      <StepsOutput
        title={(s.kind === "read" && s.file) || names[s.kind] || s.tool}
        kind={s.kind}
        command={s.command}
        output={s.output}
        live={s.status === "running" || s.status === "asking"}
      />
    ) : null;
  if (s.kind === "plan")
    return approving ? (
      <ApprovalPlan step={s} />
    ) : s.plan ? (
      <div className="steps-card steps-plan-body">
        <PlanText text={s.plan} />
      </div>
    ) : null;
  if (approving) return <Approval step={s}>{what}</Approval>;
  return (
    <>
      {((s.status === "error" && (s.note || "").length > 48) || s.status === "denied") && s.note && (
        <div className="steps-note">
          <TriangleAlert /> <span>{s.note}</span>
        </div>
      )}
      {what}
      {shotOf(s) && host.chatId && (
        <div className="steps-card steps-shot">
          <StepShot chatId={host.chatId} name={shotOf(s)} all={host.shots} />
        </div>
      )}
    </>
  );
}

/** Output longer than this many lines is folded: a command shows its end (where the result is), anything else its start. */
const FOLD = 14;
/** A card with a head that names it ("Command"), the command the way a terminal shows it ("$ npm test") or what was
 *  searched for, and under a hairline what came back. */
export function StepsOutput({
  title,
  kind,
  command,
  output,
  live,
}: {
  title: string;
  kind?: CodeStep["kind"];
  command?: string;
  output?: string;
  live?: boolean;
}) {
  const { t } = useTranslation("code");
  const shell = kind === "run",
    Icon = (kind && ICONS[kind]) || FileText;
  const text = useMemo(() => cleanOutput(output || ""), [output]);
  const lines = useMemo(() => (text ? text.split("\n") : []), [text]);
  const [all, setAll] = useState(false);
  const [copied, copy] = useCopy(command || text);
  const long = lines.length > FOLD + 4,
    cut = long && !all;
  const shown = !cut ? text : (shell ? lines.slice(-FOLD) : lines.slice(0, FOLD)).join("\n");
  const more = long && (
    <button type="button" className="steps-all" onClick={() => setAll((a) => !a)}>
      {all ? t("stepsCode.showLess") : t("stepsCode.showAll", { count: lines.length })}
    </button>
  );
  return (
    <div className={`steps-card steps-term${shell ? " shell" : ""}`}>
      <div className="steps-card-head">
        <Icon />
        <span className="steps-card-name">{title}</span>
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : command ? t("stepsCode.copyCommand") : t("common:actions.copy")}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      {command && (
        <div className="steps-cmd">
          {shell && (
            <span className="steps-prompt" aria-hidden="true">
              $
            </span>
          )}
          <pre>{command}</pre>
        </div>
      )}
      {shell && more}
      {text ? (
        <pre className={`steps-out${cut ? (shell ? " cut-top" : " cut") : ""}`}>{shown}</pre>
      ) : shell && !live ? (
        <div className="steps-none">{t("stepsCode.noOutput")}</div>
      ) : null}
      {!shell && more}
    </div>
  );
}

/** A change is folded past this many lines. */
const MOST_ROWS = 80;
type Numbered = { r: DiffRow; no: string };
/** A change to a file as a card: the file's name and how much went in and out at the top, then line by line, what
 *  went in green with a plus, what went out red with a minus, a few lines around each for the place. The lines are
 *  numbered when it's known where the change is (the first change of an edit, a file written whole); several changes
 *  of one edit come one under the other. */
function StepsChange({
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

/** The harness's to-do list: done ones ticked, the one it's on pointed out. `live`: it's being worked on right now. */
export function StepsChecklist({ todos, live }: { todos: NonNullable<CodeStep["todos"]>; live?: boolean }) {
  return (
    <ul className="steps-todo">
      {todos.map((x, i) => (
        <li key={i} className={x.status}>
          <span className="steps-tick">
            {x.status === "completed" ? (
              <Check />
            ) : x.status === "in_progress" && live ? (
              <LoaderCircle className="spin" />
            ) : null}
          </span>
          <span>{x.text}</span>
        </li>
      ))}
    </ul>
  );
}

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

/** Under an answer: the files it changed (each with how much), to open beside the chat with what changed. */
export function StepsFiles({ parts }: { parts: Part[] }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  const files = useMemo(() => {
    const by = new Map<string, { file: string; added: number; removed: number; line?: number }>();
    for (const s of parts.filter(isCode)) {
      if (!s.file || s.status !== "done" || (s.kind !== "edit" && s.kind !== "write")) continue;
      const f = by.get(s.file) || { file: s.file, added: 0, removed: 0, line: s.line };
      f.added += s.added || 0;
      f.removed += s.removed || 0;
      by.set(s.file, f);
    }
    return [...by.values()];
  }, [parts]);
  if (!files.length) return null;
  return (
    <div className="steps-files">
      <span className="steps-files-head">
        <Pencil /> {t("stepsCode.changedFiles", { count: files.length })}
      </span>
      {files.map((f) => {
        const inside = (
          <>
            {host.folder && canThumb(f.file) && <FileThumb root={host.folder} path={f.file} v={f.added + f.removed} />}
            <span>{nameOf(f.file)}</span>
            {f.added || f.removed ? (
              <span className="steps-delta">
                {!!f.added && <b className="add">+{f.added}</b>}
                {!!f.removed && <b className="del">−{f.removed}</b>}
              </span>
            ) : null}
          </>
        );
        return host.open ? (
          <button
            type="button"
            key={f.file}
            className="steps-file"
            title={t("stepsCode.fileTip", { file: f.file })}
            onClick={() => host.open!(f.file, f.line, true)}
          >
            {inside}
          </button>
        ) : (
          <span key={f.file} className="steps-file" title={f.file}>
            {inside}
          </span>
        );
      })}
    </div>
  );
}
