// Keep going, watched: above the conversation of a chat that has a loop. A slim strip says at a glance how it's going
// (in words, the round, how much of the list is met, how long it has worked) with Pause and Stop; a click opens the
// rest: the list of what "done" means (to tick, reword, drop and add to), the rounds with what each changed, how its
// checks went and what it looked like, and what it assumed or would have asked.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Hourglass,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  ShieldQuestion,
  Square,
  TriangleAlert,
  Undo2,
  VolumeX,
  X,
} from "lucide-react";
import type { LoopItem, LoopRound, LoopState } from "../../shared/loop";
import { formatTime } from "../i18n/format";
import { openPictures } from "../PictureView";
import {
  askLoop,
  CATCH_UP,
  loopBusy,
  loopChange,
  loopDo,
  loopLikely,
  loopOpen,
  loopSay,
  loopWords,
  metOf,
  ownItem,
  roundOf,
  setLoop,
  shotUrl,
  useLoop,
  useLoud,
  worked,
} from "./loop";

const OPEN = "portal-loop-open";
const keptOpen = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(OPEN) || "{}") || {};
  } catch {
    return {};
  }
};
/** A model's sentence with its `names in backticks` as code. */
const ticked = (text: string): ReactNode =>
  text.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
const clock = (at: number) => formatTime(at);

/** `copy`: where the chat's separate copy stands ("open": its changes can be reviewed and brought over with the bar
 *  above this panel). */
export function LoopPanel({ chatId, copy }: { chatId: string; copy?: "open" | "merged" | "discarded" }) {
  const { t } = useTranslation("projects");
  const l = useLoop(chatId);
  const root = useRef<HTMLDivElement>(null);
  const [byHand, setByHand] = useState<boolean | undefined>(() => keptOpen()[chatId]);
  const [loud, toggleLoud] = useLoud(chatId);
  const [doing, setDoing] = useState(""),
    [note, setNote] = useState("");
  const [looking, setLooking] = useState(false);
  const [allRounds, setAllRounds] = useState(false);
  if (!l) return null;
  // (Open while it runs, shut once it's over, until the person says otherwise for this chat.)
  const open = byHand ?? loopOpen(l);
  const toggle = () => {
    const to = !open;
    setByHand(to);
    try {
      localStorage.setItem(OPEN, JSON.stringify({ ...keptOpen(), [chatId]: to }));
    } catch {
      /* storage blocked */
    }
  };
  const { words, why } = loopWords(l),
    n = roundOf(l),
    met = metOf(l),
    busy = loopBusy(l),
    over = !loopOpen(l);
  const failed = (e: unknown) => {
    setNote((e as Error).message || t("loopPanel.failed"));
    window.setTimeout(() => setNote(""), 9000);
    askLoop(chatId, true);
  };
  const act = (what: "pause" | "resume" | "stop", more?: { maxRounds?: number; maxMinutes?: number }) => {
    if (doing) return;
    setDoing(what);
    setNote("");
    loopDo(chatId, what, more)
      .catch(failed)
      .finally(() => setDoing(""));
  };
  /** Going on after a limit takes more of what ran out. */
  const outOfRounds = l.status === "stopped" && n >= l.maxRounds,
    outOfTime = l.status === "stopped" && l.workedMinutes >= l.maxMinutes - 0.5;
  const more = {
    ...(outOfRounds ? { maxRounds: l.maxRounds + 6 } : {}),
    ...(outOfTime ? { maxMinutes: l.maxMinutes + 120 } : {}),
  };
  const goOn =
    l.status === "paused"
      ? t("loopPanel.resume")
      : outOfRounds && outOfTime
        ? t("loopPanel.resumeBoth")
        : outOfRounds
          ? t("loopPanel.resumeRounds")
          : outOfTime
            ? t("loopPanel.resumeTime")
            : t("loopPanel.resume");
  const host = () => root.current?.closest(".pj-host") || document;
  /** "Show it": to the step that waits. When none is on the page (this page missed the turn it's in), the chat's view
   *  is told to look at its turn anew, and the step is gone to as soon as it's there. */
  const toApproval = async () => {
    if (looking) return;
    const find = () => host().querySelector(".steps-step.asking"),
      wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let el = find();
    if (!el) {
      setLooking(true);
      await wait(500);
      if (!(el = find())) window.dispatchEvent(new CustomEvent(CATCH_UP, { detail: chatId }));
      for (let i = 0; i < 40 && !el; i++) {
        await wait(400);
        el = find();
      }
      setLooking(false);
    }
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    else {
      setNote(t("loopPanel.noStep"));
      window.setTimeout(() => setNote(""), 12_000);
    }
  };
  const toRound = (r: number) =>
    host().querySelector(`[data-loop-round="${r}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  /** The list as the person changed it: shown at once, then told to the server (which has the last word). */
  const save = (items: LoopItem[]) => {
    setLoop(chatId, { ...l, items });
    loopChange(chatId, { items }).catch(failed);
  };
  const change = (id: string, to: Partial<LoopItem>) => save(l.items.map((i) => (i.id === id ? { ...i, ...to } : i)));

  const likely = loopLikely(l);
  /** What it's doing right now, in its own sentence, when it says (it is the strip's main words while it works). */
  const saying = busy && !l.pausing ? (l.doing || "").trim() : "";
  const Mark =
    l.status === "done" || likely
      ? CheckCircle2
      : l.status === "waiting"
        ? ShieldQuestion
        : l.status === "holding"
          ? Hourglass
          : l.status === "paused"
            ? Pause
            : l.status === "failed"
              ? TriangleAlert
              : Repeat;
  const rounds = [...l.rounds].sort((a, b) => b.n - a.n),
    shownRounds = allRounds ? rounds : rounds.slice(0, 4);
  // (All the pictures of every round, the newest first: a round's last picture, then the one before it, and so on back
  // to the oldest round's first.)
  const shots = rounds.flatMap((r) => [...(r.shots || [])].reverse().map((s) => ({ ...s, round: r.n })));
  /** A click on one of them opens them all, to click through (newest first). */
  const view = (name: string) =>
    openPictures(
      shots.map((s) => ({
        src: shotUrl(chatId, s.name),
        title: t("loopPanel.roundRow.label", { n: s.round }),
        caption: s.of,
      })),
      Math.max(
        0,
        shots.findIndex((s) => s.name === name),
      ),
    );
  const hint =
    l.status === "done" && met.done < met.of
      ? t("loopPanel.hint.reopened")
      : l.status === "done"
        ? copy === "merged"
          ? t("loopPanel.hint.merged")
          : copy === "discarded"
            ? ""
            : t("loopPanel.hint.review")
        : l.pausing && busy
          ? t("loopPanel.hint.pausing")
          : l.pausing && l.status === "waiting"
            ? why
              ? t("loopPanel.hint.pausingAfterWhy", { why })
              : t("loopPanel.hint.pausingAfter")
            : why;

  return (
    <div
      className={`loop ${l.status}${likely ? " likely" : ""}${open ? " open" : ""}`}
      data-loop-chat={chatId}
      ref={root}
    >
      <div
        className="loop-strip"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        title={open ? t("loopPanel.collapseTip") : t("loopPanel.expandTip")}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <span className="loop-mark">
          {busy && l.status !== "holding" ? <LoaderCircle className="spin" /> : <Mark />}
        </span>
        {saying ? (
          <span className="loop-status doing" title={t("loop.statusWhy", { status: words, why: saying })}>
            <b>{saying}</b>
          </span>
        ) : (
          <span className="loop-status" title={hint ? t("loop.statusWhy", { status: words, why: hint }) : words}>
            <b>{words}</b>
            {hint && <span>: {hint}</span>}
          </span>
        )}
        {l.status === "waiting" && (
          <button
            type="button"
            className="btn small loop-show"
            disabled={looking}
            onClick={(e) => {
              e.stopPropagation();
              void toApproval();
            }}
          >
            {looking && <LoaderCircle className="spin" />}
            {t("loopPanel.showStep")}
          </button>
        )}
        {n > 0 && (
          <span className="loop-round">
            <Trans t={t} i18nKey="loopPanel.round" values={{ n, max: l.maxRounds }} components={{ s: <span /> }} />
          </span>
        )}
        {met.of > 0 && (
          <span className="loop-met" title={t("loopPanel.metTip", { done: met.done, count: met.of })}>
            <span className="loop-bar" aria-hidden="true">
              <i style={{ width: `${(met.done / met.of) * 100}%` }} />
            </span>
            <Trans t={t} i18nKey="loopPanel.met" values={{ done: met.done, of: met.of }} components={{ s: <span /> }} />
          </span>
        )}
        {l.workedMinutes >= 1 && (
          <span
            className="loop-time"
            title={t("loopPanel.timeTip", { worked: worked(l.workedMinutes), max: worked(l.maxMinutes) })}
          >
            {worked(l.workedMinutes)}
          </span>
        )}
        <span className="loop-fill" />
        <span className="loop-acts" onClick={(e) => e.stopPropagation()}>
          {l.quiet && (
            <button
              type="button"
              className={`icon-btn${loud ? "" : " on"}`}
              aria-pressed={!loud}
              title={loud ? t("loopPanel.hideQuietTip") : t("loopPanel.showQuietTip")}
              onClick={toggleLoud}
            >
              <VolumeX />
            </button>
          )}
          {(busy || l.status === "waiting") && (
            <button
              type="button"
              className="icon-btn"
              disabled={!!doing || !!l.pausing}
              title={l.pausing ? t("loopPanel.pausingTip") : t("loopPanel.pauseTip")}
              onClick={() => act("pause")}
            >
              {doing === "pause" ? <LoaderCircle className="spin" /> : <Pause />}
            </button>
          )}
          {(l.status === "paused" ||
            l.status === "stopped" ||
            l.status === "failed" ||
            (l.status === "done" && met.done < met.of)) && (
            <button
              type="button"
              className="icon-btn"
              disabled={!!doing}
              title={l.status === "done" ? t("loopPanel.resumeReopenedTip") : goOn}
              onClick={() => act("resume", more)}
            >
              {doing === "resume" ? <LoaderCircle className="spin" /> : <Play />}
            </button>
          )}
          {!over && (
            <button
              type="button"
              className="icon-btn"
              disabled={!!doing}
              title={t("loopPanel.stopTip")}
              onClick={() => act("stop")}
            >
              {doing === "stop" ? <LoaderCircle className="spin" /> : <Square />}
            </button>
          )}
        </span>
        <ChevronDown className={`loop-chev${open ? " open" : ""}`} aria-hidden="true" />
      </div>
      {note && (
        <div className="loop-note" role="alert">
          <TriangleAlert /> <span>{note}</span>
        </div>
      )}
      {open && (
        <div className="loop-body">
          {l.goal && <Goal text={l.goal} />}
          {l.status === "done" && met.done === met.of && (
            <p className="loop-say ok">
              <CheckCircle2 />{" "}
              <span>
                {copy === "merged"
                  ? t("loopPanel.done.merged")
                  : copy === "discarded"
                    ? t("loopPanel.done.discarded")
                    : t("loopPanel.done.open")}
              </span>
            </p>
          )}
          {l.status === "waiting" && (
            <p className="loop-say warn">
              <ShieldQuestion /> <span>{why ? t("loopPanel.waitingWhy", { why }) : t("loopPanel.waiting")}</span>
            </p>
          )}
          {l.status === "holding" && (
            <p className="loop-say">
              <Hourglass /> <span>{t("loopPanel.holding", { why })}</span>
            </p>
          )}
          {(l.status === "stopped" || l.status === "failed") && (
            <div className={`loop-say ${likely ? "ok" : "warn"}`}>
              {likely ? (
                <>
                  <CheckCircle2 />{" "}
                  <span>
                    {copy === "merged"
                      ? t("loopPanel.likely.merged")
                      : copy === "discarded"
                        ? t("loopPanel.likely.discarded")
                        : t("loopPanel.likely.open")}
                  </span>
                </>
              ) : (
                <>
                  <TriangleAlert />{" "}
                  <span>
                    {why
                      ? t("loopPanel.stoppedWhy", { status: words, why })
                      : t("loopPanel.stopped", { status: words })}
                  </span>
                </>
              )}
              <span className="loop-say-acts">
                <button type="button" className="btn small" disabled={!!doing} onClick={() => act("resume", more)}>
                  <Play /> {t("loopPanel.resume")}
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={!!doing}
                  title={t("loopPanel.moreRoundsTip", { count: l.maxRounds + 6 })}
                  onClick={() => act("resume", { ...more, maxRounds: l.maxRounds + 6 })}
                >
                  {t("loopPanel.moreRounds")}
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={!!doing}
                  title={t("loopPanel.moreTimeTip", { time: worked(l.maxMinutes + 120) })}
                  onClick={() => act("resume", { ...more, maxMinutes: l.maxMinutes + 120 })}
                >
                  {t("loopPanel.moreTime")}
                </button>
              </span>
            </div>
          )}

          <Checklist l={l} onChange={change} onAdd={(text) => save([...l.items, ownItem(text)])} />

          {rounds.length > 0 && (
            <section className="loop-sec">
              <h4>
                {t("loopPanel.rounds")}{" "}
                <span>{t("loopPanel.roundsOf", { count: rounds.length, max: l.maxRounds })}</span>
              </h4>
              <ol className="loop-rounds">
                {shownRounds.map((r) => (
                  <Round
                    key={r.n}
                    r={r}
                    chatId={chatId}
                    now={busy && r.n === n && !r.endedAt}
                    onShow={() => toRound(r.n)}
                    onShot={view}
                  />
                ))}
              </ol>
              {rounds.length > shownRounds.length && (
                <button type="button" className="link-btn" onClick={() => setAllRounds(true)}>
                  {t("loopPanel.showAllRounds", { count: rounds.length })}
                </button>
              )}
            </section>
          )}

          {l.questions.length > 0 && (
            <details className="loop-fold" open={over || undefined}>
              <summary>
                <ChevronRight /> {t("loopPanel.questions")} <span>{l.questions.length}</span>
              </summary>
              <ul>
                {l.questions.map((q, i) => (
                  <li key={i}>
                    <span>{ticked(q)}</span>
                    <Reply chatId={chatId} about={q} onError={failed} />
                  </li>
                ))}
              </ul>
            </details>
          )}
          {l.assumptions.length > 0 && (
            <details className="loop-fold">
              <summary>
                <ChevronRight /> {t("loopPanel.assumptions")} <span>{l.assumptions.length}</span>
              </summary>
              <ul>
                {l.assumptions.map((a, i) => (
                  <li key={i}>
                    <span>{ticked(a)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** What was asked, in two lines at most until it's clicked (the conversation has it only inside its first round). */
function Goal({ text }: { text: string }) {
  const { t } = useTranslation("projects");
  const [all, setAll] = useState(false);
  return (
    <button
      type="button"
      className={`loop-goal${all ? " open" : ""}`}
      aria-expanded={all}
      title={all ? t("loopPanel.collapseTip") : t("loopPanel.expandTip")}
      onClick={() => setAll((a) => !a)}
    >
      <span>
        <b>{t("loopPanel.task")}</b> {text}
      </span>
    </button>
  );
}

/** What "done" means: every item with its state, and the person's hand in it. */
function Checklist({
  l,
  onChange,
  onAdd,
}: {
  l: LoopState;
  onChange: (id: string, to: Partial<LoopItem>) => void;
  onAdd: (text: string) => void;
}) {
  const { t: tr } = useTranslation("projects");
  const [adding, setAdding] = useState(false),
    [text, setText] = useState("");
  const met = metOf(l);
  const add = () => {
    const t = text.replace(/\s+/g, " ").trim().slice(0, 300);
    if (t) onAdd(t);
    setText("");
  };
  return (
    <section className="loop-sec">
      <h4>
        {tr("loopPanel.doneWhen")}{" "}
        {met.of > 0 && <span>{tr("loopPanel.metCount", { done: met.done, of: met.of })}</span>}
        <button type="button" className="icon-btn" title={tr("loopPanel.addTip")} onClick={() => setAdding(true)}>
          <Plus />
        </button>
      </h4>
      {!l.items.length && !adding && (
        <p className="loop-none">{l.status === "planning" ? tr("loopPanel.writingList") : tr("loopPanel.noItems")}</p>
      )}
      <ul className="loop-items">
        {l.items.map((it) => (
          <Item key={it.id} it={it} onChange={(to) => onChange(it.id, to)} />
        ))}
        {adding && (
          <li className="loop-item adding">
            <span className="loop-tick" aria-hidden="true" />
            <input
              className="pj-rename loop-field"
              autoFocus
              value={text}
              maxLength={300}
              placeholder={tr("loopPanel.newItem")}
              aria-label={tr("loopPanel.newItem")}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => {
                add();
                setAdding(false);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                } else if (e.key === "Escape") {
                  setText("");
                  setAdding(false);
                }
              }}
            />
          </li>
        )}
      </ul>
    </section>
  );
}

function Item({ it, onChange }: { it: LoopItem; onChange: (to: Partial<LoopItem>) => void }) {
  const { t } = useTranslation("projects");
  const [wording, setWording] = useState(false),
    [more, setMore] = useState(false);
  const done = it.state === "done",
    dropped = it.state === "dropped";
  const metLine =
    it.by === "check"
      ? t("loopPanel.item.metByCheck")
      : it.by === "judge"
        ? t("loopPanel.item.metByJudge")
        : it.by === "builder"
          ? t("loopPanel.item.metByBuilder")
          : it.by === "person"
            ? t("loopPanel.item.metByPerson")
            : t("loopPanel.item.met");
  const tickTip = dropped
    ? t("loopPanel.item.removedTip")
    : done
      ? [metLine, it.evidence, t("loopPanel.item.untick")].filter(Boolean).join("\n")
      : `${it.by === "builder" && it.evidence ? t("loopPanel.item.notMetBuilder") : t("loopPanel.item.notMet")}\n${t("loopPanel.item.tick")}`;
  return (
    <li className={`loop-item ${it.state}`}>
      <button
        type="button"
        className="loop-tick"
        role="checkbox"
        aria-checked={done}
        disabled={dropped}
        title={tickTip}
        onClick={() => onChange({ state: done ? "open" : "done", by: "person" })}
      >
        {done && <Check />}
      </button>
      <div className="loop-item-main">
        {wording ? (
          <Reword
            text={it.text}
            onDone={(t) => {
              setWording(false);
              if (t) onChange({ text: t, by: "person" });
            }}
          />
        ) : (
          <span
            className={`loop-item-text${it.evidence && !dropped ? " can" : ""}`}
            title={dropped ? undefined : it.evidence ? t("loopPanel.item.textDetailsTip") : t("loopPanel.item.textTip")}
            onClick={() => {
              if (it.evidence) setMore((m) => !m);
            }}
            onDoubleClick={() => {
              if (!dropped) setWording(true);
            }}
          >
            {ticked(it.text)}
            {(it.own || it.by === "person") && (
              <small title={it.own ? t("loopPanel.item.addedTip") : t("loopPanel.item.setTip")}>
                {t("loopPanel.item.you")}
              </small>
            )}
          </span>
        )}
        {it.evidence && !dropped && !wording && (!done || more) && (
          <button
            type="button"
            className={`loop-evidence${more ? " open" : ""}`}
            aria-expanded={more}
            title={more ? t("loopPanel.collapseTip") : t("loopPanel.expandTip")}
            onClick={() => setMore((m) => !m)}
          >
            {it.evidence}
          </button>
        )}
      </div>
      <span className="loop-item-acts">
        {dropped ? (
          <button
            type="button"
            className="icon-btn"
            title={t("loopPanel.item.restoreTip")}
            onClick={() => onChange({ state: "open", by: "person" })}
          >
            <Undo2 />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.edit")}
              onClick={() => setWording(true)}
            >
              <Pencil />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("loopPanel.item.removeTip")}
              onClick={() => onChange({ state: "dropped", by: "person" })}
            >
              <X />
            </button>
          </>
        )}
      </span>
    </li>
  );
}

/** An item's words being changed (the chat's RenameField, for a longer text): Enter or leaving keeps them, Escape not. */
function Reword({ text: was, onDone }: { text: string; onDone: (text: string | null) => void }) {
  const { t: tr } = useTranslation("projects");
  const [text, setText] = useState(was);
  const field = useRef<HTMLInputElement>(null),
    over = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const end = (keep: boolean) => {
    if (over.current) return;
    over.current = true;
    const t = text.replace(/\s+/g, " ").trim().slice(0, 300);
    onDone(keep && t && t !== was ? t : null);
  };
  return (
    <input
      ref={field}
      className="pj-rename loop-field"
      value={text}
      maxLength={300}
      aria-label={tr("loopPanel.item.textAria")}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          end(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          end(false);
        }
      }}
    />
  );
}

/** One round, in a line: how long, how much it changed, how its checks went, what the judge still misses, and what it
 *  looked like. A click shows it in the conversation. */
function Round({
  r,
  chatId,
  now,
  onShow,
  onShot,
}: {
  r: LoopRound;
  chatId: string;
  now: boolean;
  onShow: () => void;
  onShot: (name: string) => void;
}) {
  const { t } = useTranslation("projects");
  const mins = r.endedAt ? (r.endedAt - r.startedAt) / 60000 : 0,
    c = r.changed,
    shots = r.shots || [];
  const said: ReactNode = r.verdict ? (
    r.verdict.done ? (
      <span className="ok">{t("loopPanel.roundRow.allMet")}</span>
    ) : r.verdict.missing[0] ? (
      r.verdict.missing.length > 1 ? (
        t("loopPanel.roundRow.missingMore", { item: r.verdict.missing[0], count: r.verdict.missing.length - 1 })
      ) : (
        t("loopPanel.roundRow.missing", { item: r.verdict.missing[0] })
      )
    ) : null
  ) : (
    r.note || r.summary || null
  );
  const saidTitle = r.verdict
    ? `${r.verdict.by ? `${t("loopPanel.roundRow.judgedBy", { by: r.verdict.by, time: clock(r.verdict.at) })}\n` : ""}${r.verdict.done ? t("loopPanel.roundRow.allMetTip") : r.verdict.missing.map((m) => `• ${m}`).join("\n")}`
    : r.note || r.summary || "";
  return (
    <li className={`loop-round-row${now ? " now" : ""}`}>
      <button
        type="button"
        className="loop-round-main"
        title={`${t("loopPanel.roundRow.tip", { n: r.n, time: clock(r.startedAt) })}${r.summary ? `\n${r.summary}` : ""}`}
        onClick={onShow}
      >
        <b>{t("loopPanel.roundRow.label", { n: r.n })}</b>
        <span className="loop-round-how">
          {now ? (
            <span className="dots">{t("loopPanel.roundRow.inProgress")}</span>
          ) : r.endedAt ? (
            <span>{mins < 1 ? t("loopPanel.roundRow.underMinute") : worked(mins)}</span>
          ) : null}
          {c &&
            (c.files > 0 ? (
              <span>
                <Trans
                  t={t}
                  i18nKey="loopPanel.roundRow.changed"
                  count={c.files}
                  values={{ added: c.added, removed: c.removed }}
                  components={{ add: <b className="add" />, del: <b className="del" /> }}
                />
              </span>
            ) : !now ? (
              <span>{t("loopPanel.roundRow.noChanges")}</span>
            ) : null)}
        </span>
      </button>
      {(r.checks?.length || 0) > 0 && (
        <span className="loop-checks" aria-label={t("loopPanel.roundRow.checksAria")}>
          {r.checks!.map((k, i) =>
            !k.ok && /^look\b/i.test(k.name) ? (
              // (Looking at the pages found something new: an observation for the next round, which doesn't hold up "done".)
              <i
                key={i}
                className="seen"
                title={`${t("loopPanel.roundRow.seenTip", { name: k.name })}${k.detail ? `\n${k.detail}` : ""}`}
              >
                <span>{k.name}</span>
              </i>
            ) : (
              <i
                key={i}
                className={k.ok ? "ok" : "bad"}
                title={`${k.ok ? t("loopPanel.roundRow.passedTip", { name: k.name }) : t("loopPanel.roundRow.failedTip", { name: k.name })}${k.detail ? `\n${k.detail}` : ""}`}
              >
                {k.ok ? <Check /> : <TriangleAlert />}
                <span>{k.name}</span>
              </i>
            ),
          )}
        </span>
      )}
      {said && (
        <span className="loop-verdict" title={saidTitle}>
          {said}
        </span>
      )}
      {shots.length > 0 && (
        <span className="loop-shots">
          {shots.slice(0, 3).map((s) => (
            <button
              type="button"
              key={s.name}
              className="cs-thumb loop-shot"
              title={s.of || s.name}
              onClick={() => onShot(s.name)}
            >
              <img src={shotUrl(chatId, s.name)} alt={s.of || s.name} loading="lazy" draggable={false} />
            </button>
          ))}
          {shots.length > 3 && (
            <button
              type="button"
              className="loop-shot-more"
              title={t("loopPanel.roundRow.morePictures", { count: shots.length - 3 })}
              onClick={() => onShot(shots[3].name)}
            >
              +{shots.length - 3}
            </button>
          )}
        </span>
      )}
    </li>
  );
}

/** A question it kept, answered in a line: the answer goes to the builder with its next round. */
function Reply({ chatId, about, onError }: { chatId: string; about: string; onError: (e: unknown) => void }) {
  const { t } = useTranslation("projects");
  const [text, setText] = useState(""),
    [state, setState] = useState<"" | "busy" | "told">("");
  const send = () => {
    const said = text.trim();
    if (!said || state === "busy") return;
    setState("busy");
    loopSay(chatId, `About your question “${about}”: ${said}`).then(
      () => {
        setText("");
        setState("told");
      },
      (e) => {
        setState("");
        onError(e);
      },
    );
  };
  if (state === "told")
    return (
      <small className="loop-told">
        <Check /> {t("loopPanel.reply.sent")}{" "}
        <button type="button" className="link-btn" onClick={() => setState("")}>
          {t("loopPanel.reply.addMore")}
        </button>
      </small>
    );
  return (
    <span className="loop-reply">
      <input
        value={text}
        maxLength={2000}
        placeholder={t("loopPanel.reply.placeholder")}
        aria-label={t("loopPanel.reply.aria", { question: about })}
        disabled={state === "busy"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <button
        type="button"
        className="btn small"
        disabled={!text.trim() || state === "busy"}
        title={t("loopPanel.reply.sendTip")}
        onClick={send}
      >
        {state === "busy" ? <LoaderCircle className="spin" /> : t("loopPanel.reply.send")}
      </button>
    </span>
  );
}
