// Keep going, watched: above the conversation of a chat that has a loop. A slim strip says at a glance how it's going
// (in words, the round, how much of the list is met, how long it has worked) with Pause and Stop; a click opens the
// rest: the list of what "done" means (to tick, reword, drop and add to), the rounds with what each changed, how its
// checks went and what it looked like, and what it assumed or would have asked.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Hourglass, LoaderCircle, Pause, Pencil, Play, Plus, Repeat, ShieldQuestion, Square, TriangleAlert, Undo2, VolumeX, X } from "lucide-react";
import type { LoopItem, LoopRound, LoopState } from "../../shared/loop";
import { count } from "../code/StepsDiff";
import { askLoop, CATCH_UP, loopBusy, loopChange, loopDo, loopLikely, loopOpen, loopSay, loopWords, metOf, ownItem, roundOf, setLoop, shotUrl, useLoop, useLoud, worked } from "./loop";

const OPEN = "portal-loop-open";
const keptOpen = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(OPEN) || "{}") || {}; } catch { return {}; } };
const BY: Record<NonNullable<LoopItem["by"]>, string> = { check: "an automatic check", judge: "the judge", builder: "the builder itself (not final: the checks and the judge decide)", person: "you" };
/** A model's sentence with its `names in backticks` as code. */
const ticked = (text: string): ReactNode => text.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** `copy`: where the chat's separate copy stands ("open": its changes can be reviewed and brought over with the bar
 *  above this panel). */
export function LoopPanel({ chatId, copy }: { chatId: string; copy?: "open" | "merged" | "discarded" }) {
  const l = useLoop(chatId);
  const root = useRef<HTMLDivElement>(null);
  const [byHand, setByHand] = useState<boolean | undefined>(() => keptOpen()[chatId]);
  const [loud, toggleLoud] = useLoud(chatId);
  const [doing, setDoing] = useState(""), [note, setNote] = useState("");
  const [shot, setShot] = useState<number | null>(null), [looking, setLooking] = useState(false);
  const [allRounds, setAllRounds] = useState(false);
  if (!l) return null;
  // (Open while it runs, shut once it's over, until the person says otherwise for this chat.)
  const open = byHand ?? loopOpen(l);
  const toggle = () => { const to = !open; setByHand(to); try { localStorage.setItem(OPEN, JSON.stringify({ ...keptOpen(), [chatId]: to })); } catch { /* storage blocked */ } };
  const { words, why } = loopWords(l), n = roundOf(l), met = metOf(l), busy = loopBusy(l), over = !loopOpen(l);
  const failed = (e: unknown) => { setNote((e as Error).message || "That didn't work."); window.setTimeout(() => setNote(""), 9000); askLoop(chatId, true); };
  const act = (what: "pause" | "resume" | "stop", more?: { maxRounds?: number; maxMinutes?: number }) => { if (doing) return; setDoing(what); setNote(""); loopDo(chatId, what, more).catch(failed).finally(() => setDoing("")); };
  /** Going on after a limit takes more of what ran out. */
  const outOfRounds = l.status === "stopped" && n >= l.maxRounds, outOfTime = l.status === "stopped" && l.workedMinutes >= l.maxMinutes - 0.5;
  const more = { ...(outOfRounds ? { maxRounds: l.maxRounds + 6 } : {}), ...(outOfTime ? { maxMinutes: l.maxMinutes + 120 } : {}) };
  const goOn = l.status === "paused" ? "Go on" : `Take it up again${outOfRounds ? ", with 6 more rounds" : ""}${outOfTime ? `${outOfRounds ? " and" : ", with"} 2 more hours` : ""}`;
  const host = () => root.current?.closest(".pj-host") || document;
  /** "Show it": to the step that waits. When none is on the page (this page missed the turn it's in), the chat's view
   *  is told to look at its turn anew, and the step is gone to as soon as it's there. */
  const toApproval = async () => {
    if (looking) return;
    const find = () => host().querySelector(".steps-step.asking"), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let el = find();
    if (!el) {
      setLooking(true);
      await wait(500);
      if (!(el = find())) window.dispatchEvent(new CustomEvent(CATCH_UP, { detail: chatId }));
      for (let i = 0; i < 40 && !el; i++) { await wait(400); el = find(); }
      setLooking(false);
    }
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    else { setNote("The step that waits for you isn't showing yet. Try once more in a moment; if it still isn't there, load the page again."); window.setTimeout(() => setNote(""), 12_000); }
  };
  const toRound = (r: number) => host().querySelector(`[data-loop-round="${r}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  /** The list as the person changed it: shown at once, then told to the server (which has the last word). */
  const save = (items: LoopItem[]) => { setLoop(chatId, { ...l, items }); loopChange(chatId, { items }).catch(failed); };
  const change = (id: string, to: Partial<LoopItem>) => save(l.items.map((i) => (i.id === id ? { ...i, ...to } : i)));

  const likely = loopLikely(l);
  /** What it's doing right now, in its own sentence, when it says (it is the strip's main words while it works). */
  const saying = busy && !l.pausing ? (l.doing || "").trim() : "";
  const Mark = l.status === "done" || likely ? CheckCircle2 : l.status === "waiting" ? ShieldQuestion : l.status === "holding" ? Hourglass : l.status === "paused" ? Pause : l.status === "failed" ? TriangleAlert : Repeat;
  const rounds = [...l.rounds].sort((a, b) => b.n - a.n), shownRounds = allRounds ? rounds : rounds.slice(0, 4);
  const shots = rounds.flatMap((r) => (r.shots || []).map((s) => ({ ...s, round: r.n })));
  const hint = l.status === "done" && met.done < met.of ? "but something on the list is open again" : l.status === "done" ? (copy === "merged" ? "it's in the project" : copy === "discarded" ? "" : "review what it built and bring it into the project, above") : l.pausing && busy ? "pausing once this step is through" : l.pausing && l.status === "waiting" ? `${why ? `${why} ` : ""}(it pauses after that)` : why;

  return (
    <div className={`loop ${l.status}${likely ? " likely" : ""}${open ? " open" : ""}`} data-loop-chat={chatId} ref={root}>
      <div className="loop-strip" role="button" tabIndex={0} aria-expanded={open} title={open ? "Fold this away (the line stays)" : "Show the list of what done means, the rounds, and what it assumed"}
        onClick={toggle} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(); } }}>
        <span className="loop-mark">{busy && l.status !== "holding" ? <LoaderCircle className="spin" /> : <Mark />}</span>
        {saying ? <span className="loop-status doing" title={`${words}: ${saying}`}><b>{saying}</b></span>
          : <span className="loop-status" title={`${words}${hint ? `: ${hint}` : ""}`}><b>{words}</b>{hint && <span>: {hint}</span>}</span>}
        {l.status === "waiting" && <button type="button" className="btn small loop-show" title="Show the step that waits for your OK" disabled={looking} onClick={(e) => { e.stopPropagation(); void toApproval(); }}>{looking && <LoaderCircle className="spin" />}Show it</button>}
        {n > 0 && <span className="loop-round" title={`It has gone round ${count(n, "time")}, of ${l.maxRounds} at the most`}>Round {n} <span>of {l.maxRounds}</span></span>}
        {met.of > 0 && <span className="loop-met" title={`${met.done} of the ${count(met.of, "thing")} on its list are met`}><span className="loop-bar" aria-hidden="true"><i style={{ width: `${(met.done / met.of) * 100}%` }} /></span>{met.done} of {met.of}<span> done</span></span>}
        {l.workedMinutes >= 1 && <span className="loop-time" title={`It has worked for ${worked(l.workedMinutes)}, of ${worked(l.maxMinutes)} at the most (waiting doesn't count)`}>{worked(l.workedMinutes)}</span>}
        <span className="loop-fill" />
        <span className="loop-acts" onClick={(e) => e.stopPropagation()}>
          {l.quiet && <button type="button" className={`icon-btn${loud ? "" : " on"}`} aria-pressed={!loud} title={loud ? "Quiet is on, and you're shown everything it says all the same. Click to fold away what it says between its steps." : "Quiet: what it says between its steps is folded away here. Click to see everything."} onClick={toggleLoud}><VolumeX /></button>}
          {(busy || l.status === "waiting") && <button type="button" className="icon-btn" disabled={!!doing || !!l.pausing} title={l.pausing ? "It pauses as soon as the step it's at is through" : "Pause: it finishes the step it's at, then waits until you let it go on"} onClick={() => act("pause")}>{doing === "pause" ? <LoaderCircle className="spin" /> : <Pause />}</button>}
          {(l.status === "paused" || l.status === "stopped" || l.status === "failed" || (l.status === "done" && met.done < met.of)) && <button type="button" className="icon-btn" disabled={!!doing} title={l.status === "done" ? "Send it on: something on its list is open again" : goOn} onClick={() => act("resume", more)}>{doing === "resume" ? <LoaderCircle className="spin" /> : <Play />}</button>}
          {!over && <button type="button" className="icon-btn" disabled={!!doing} title="Stop here. What it built so far stays in its copy, and it can be taken up again." onClick={() => act("stop")}>{doing === "stop" ? <LoaderCircle className="spin" /> : <Square />}</button>}
        </span>
        <ChevronDown className={`loop-chev${open ? " open" : ""}`} aria-hidden="true" />
      </div>
      {note && <div className="loop-note" role="alert"><TriangleAlert /> <span>{note}</span></div>}
      {open && (
        <div className="loop-body">
          {l.goal && <Goal text={l.goal} />}
          {l.status === "done" && met.done === met.of && <p className="loop-say ok"><CheckCircle2 /> <span>Everything on the list is met. {copy === "merged" ? "What it built is in the project." : copy === "discarded" ? "Its separate copy was thrown away." : "Review what it built and bring it into the project: the bar above this, “Working in a separate copy”."}</span></p>}
          {l.status === "waiting" && <p className="loop-say warn"><ShieldQuestion /> <span>It wants to do something it has to ask about first{why ? `: ${why}` : ""}. It goes on by itself once you've answered.</span></p>}
          {l.status === "holding" && <p className="loop-say"><Hourglass /> <span>Holding: {why}. Nothing is wanted of you.</span></p>}
          {(l.status === "stopped" || l.status === "failed") && (
            <div className={`loop-say ${likely ? "ok" : "warn"}`}>
              {likely ? <><CheckCircle2 /> <span>It looks finished: its last rounds changed almost nothing and only gathered proof, so it stopped by itself{l.why ? ` (${l.why.trim().replace(/\.$/, "")})` : ""}. {copy === "merged" ? "What it built is in the project." : copy === "discarded" ? "Its separate copy was thrown away." : "Review what it built and bring it into the project: the bar above this, \u201cWorking in a separate copy\u201d."} If something is still missing, add it to the list and send it on.</span></>
                : <><TriangleAlert /> <span>{words}{why ? `: ${why}` : ""}. What it built so far is in its copy{copy === "open" ? " (the bar above)" : ""}.</span></>}
              <span className="loop-say-acts">
                <button type="button" className="btn small" disabled={!!doing} title="Go on where it was, with the limits as they are" onClick={() => act("resume", more)}><Play /> Take it up again</button>
                <button type="button" className="btn small" disabled={!!doing} title={`Go on, with ${l.maxRounds + 6} rounds at the most instead of ${l.maxRounds}`} onClick={() => act("resume", { ...more, maxRounds: l.maxRounds + 6 })}>+6 rounds</button>
                <button type="button" className="btn small" disabled={!!doing} title={`Go on, with ${worked(l.maxMinutes + 120)} of work at the most instead of ${worked(l.maxMinutes)}`} onClick={() => act("resume", { ...more, maxMinutes: l.maxMinutes + 120 })}>+2 hours</button>
              </span>
            </div>
          )}

          <Checklist l={l} onChange={change} onAdd={(text) => save([...l.items, ownItem(text)])} />

          {rounds.length > 0 && (
            <section className="loop-sec">
              <h4>Rounds <span>{rounds.length} of {l.maxRounds} at the most</span></h4>
              <ol className="loop-rounds">
                {shownRounds.map((r) => <Round key={r.n} r={r} chatId={chatId} now={busy && r.n === n && !r.endedAt} onShow={() => toRound(r.n)} onShot={(name) => setShot(shots.findIndex((s) => s.round === r.n && s.name === name))} />)}
              </ol>
              {rounds.length > shownRounds.length && <button type="button" className="link-btn" onClick={() => setAllRounds(true)}>Show all {rounds.length} rounds</button>}
            </section>
          )}

          {l.questions.length > 0 && (
            <details className="loop-fold" open={over || undefined}>
              <summary><ChevronRight /> Questions it kept for you <span>{l.questions.length}</span></summary>
              <ul>{l.questions.map((q, i) => <li key={i}><span>{ticked(q)}</span><Reply chatId={chatId} about={q} onError={failed} /></li>)}</ul>
            </details>
          )}
          {l.assumptions.length > 0 && (
            <details className="loop-fold">
              <summary><ChevronRight /> What it assumed instead of asking <span>{l.assumptions.length}</span></summary>
              <ul>{l.assumptions.map((a, i) => <li key={i}><span>{ticked(a)}</span></li>)}</ul>
            </details>
          )}
        </div>
      )}
      {shot != null && shots[shot] && <Shots chatId={chatId} shots={shots} at={shot} onAt={setShot} onClose={() => setShot(null)} />}
    </div>
  );
}

/** What was asked, in two lines at most until it's clicked (the conversation has it only inside its first round). */
function Goal({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  return <button type="button" className={`loop-goal${all ? " open" : ""}`} aria-expanded={all} title={all ? "Fold" : "Show all of what was asked"} onClick={() => setAll((a) => !a)}><span><b>Asked</b> {text}</span></button>;
}

/** What "done" means: every item with its state, and the person's hand in it. */
function Checklist({ l, onChange, onAdd }: { l: LoopState; onChange: (id: string, to: Partial<LoopItem>) => void; onAdd: (text: string) => void }) {
  const [adding, setAdding] = useState(false), [text, setText] = useState("");
  const met = metOf(l);
  const add = () => { const t = text.replace(/\s+/g, " ").trim().slice(0, 300); if (t) onAdd(t); setText(""); };
  return (
    <section className="loop-sec">
      <h4>What done means {met.of > 0 && <span>{met.done} of {met.of} met</span>}
        <button type="button" className="icon-btn" title="Add something that has to be true for it to be done. Its next round is told." onClick={() => setAdding(true)}><Plus /></button></h4>
      {!l.items.length && !adding && <p className="loop-none">{l.status === "planning" ? "It's writing the list now…" : "Nothing on the list yet."}</p>}
      <ul className="loop-items">
        {l.items.map((it) => <Item key={it.id} it={it} onChange={(to) => onChange(it.id, to)} />)}
        {adding && (
          <li className="loop-item adding">
            <span className="loop-tick" aria-hidden="true" />
            <input className="pj-rename loop-field" autoFocus value={text} maxLength={300} placeholder="Something that has to be true…" aria-label="A new item for the list"
              onChange={(e) => setText(e.target.value)} onBlur={() => { add(); setAdding(false); }}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); add(); } else if (e.key === "Escape") { setText(""); setAdding(false); } }} />
          </li>
        )}
      </ul>
    </section>
  );
}

function Item({ it, onChange }: { it: LoopItem; onChange: (to: Partial<LoopItem>) => void }) {
  const [wording, setWording] = useState(false), [more, setMore] = useState(false);
  const done = it.state === "done", dropped = it.state === "dropped";
  const who = it.by ? BY[it.by] : "";
  return (
    <li className={`loop-item ${it.state}`}>
      <button type="button" className="loop-tick" role="checkbox" aria-checked={done} disabled={dropped}
        title={dropped ? "Taken off the list" : done ? `Met${who ? `: ${who} said so` : ""}.${it.evidence ? `\n${it.evidence}\n` : " "}Click if it isn't.` : `Not met yet${it.by === "builder" && it.evidence ? " (the builder thinks it is; that alone doesn't count)" : ""}. Click to tick it off yourself.`}
        onClick={() => onChange({ state: done ? "open" : "done", by: "person" })}>{done && <Check />}</button>
      <div className="loop-item-main">
        {wording ? <Reword text={it.text} onDone={(t) => { setWording(false); if (t) onChange({ text: t, by: "person" }); }} />
          : <span className={`loop-item-text${it.evidence && !dropped ? " can" : ""}`} title={dropped ? undefined : `${it.evidence ? (done ? "Click to see why it counts as met. " : "Click to see all of what's still wrong. ") : ""}Double-click to reword`} onClick={() => { if (it.evidence) setMore((m) => !m); }} onDoubleClick={() => { if (!dropped) setWording(true); }}>{ticked(it.text)}{(it.own || it.by === "person") && <small title={it.own ? "You added this" : "You set this yourself"}>you</small>}</span>}
        {it.evidence && !dropped && !wording && (!done || more) && <button type="button" className={`loop-evidence${more ? " open" : ""}`} aria-expanded={more} title={more ? "Fold" : "Show all of it"} onClick={() => setMore((m) => !m)}>{it.evidence}</button>}
      </div>
      <span className="loop-item-acts">
        {dropped ? <button type="button" className="icon-btn" title="Put it back on the list" onClick={() => onChange({ state: "open", by: "person" })}><Undo2 /></button>
          : <>
            <button type="button" className="icon-btn" title="Reword (or double-click it)" onClick={() => setWording(true)}><Pencil /></button>
            <button type="button" className="icon-btn" title="Take it off the list: it no longer has to be met (it stays here, struck through)" onClick={() => onChange({ state: "dropped", by: "person" })}><X /></button>
          </>}
      </span>
    </li>
  );
}

/** An item's words being changed (the chat's RenameField, for a longer text): Enter or leaving keeps them, Escape not. */
function Reword({ text: was, onDone }: { text: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(was);
  const field = useRef<HTMLInputElement>(null), over = useRef(false);
  useEffect(() => { field.current?.focus(); field.current?.select(); }, []);
  const end = (keep: boolean) => { if (over.current) return; over.current = true; const t = text.replace(/\s+/g, " ").trim().slice(0, 300); onDone(keep && t && t !== was ? t : null); };
  return <input ref={field} className="pj-rename loop-field" value={text} maxLength={300} aria-label="The item's words" onChange={(e) => setText(e.target.value)} onBlur={() => end(true)}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); end(true); } else if (e.key === "Escape") { e.preventDefault(); end(false); } }} />;
}

/** One round, in a line: how long, how much it changed, how its checks went, what the judge still misses, and what it
 *  looked like. A click shows it in the conversation. */
function Round({ r, chatId, now, onShow, onShot }: { r: LoopRound; chatId: string; now: boolean; onShow: () => void; onShot: (name: string) => void }) {
  const mins = r.endedAt ? (r.endedAt - r.startedAt) / 60000 : 0, c = r.changed, shots = r.shots || [];
  const said: ReactNode = r.verdict ? (r.verdict.done ? <span className="ok">Judged: everything is met</span> : r.verdict.missing[0] ? <>Still missing: {r.verdict.missing[0]}{r.verdict.missing.length > 1 && ` (and ${r.verdict.missing.length - 1} more)`}</> : null) : r.note || r.summary || null;
  const saidTitle = r.verdict ? `${r.verdict.by ? `Judged by ${r.verdict.by}, ${clock(r.verdict.at)}\n` : ""}${r.verdict.done ? "Everything on the list is met." : r.verdict.missing.map((m) => `• ${m}`).join("\n")}` : r.note || r.summary || "";
  return (
    <li className={`loop-round-row${now ? " now" : ""}`}>
      <button type="button" className="loop-round-main" title={`Round ${r.n}, started ${clock(r.startedAt)}: show it in the conversation${r.summary ? `\n${r.summary}` : ""}`} onClick={onShow}>
        <b>Round {r.n}</b>
        <span className="loop-round-how">
          {now ? <span className="dots">under way</span> : r.endedAt ? <span>{mins < 1 ? "under a minute" : worked(mins)}</span> : null}
          {c && (c.files > 0 ? <span><b className="add">+{c.added}</b> <b className="del">−{c.removed}</b> in {count(c.files, "file")}</span> : !now ? <span>changed nothing</span> : null)}
        </span>
      </button>
      {(r.checks?.length || 0) > 0 && (
        <span className="loop-checks" aria-label="Its checks">
          {r.checks!.map((k, i) => (!k.ok && /^look\b/i.test(k.name)
            // (Looking at the pages found something new: an observation for the next round, which doesn't hold up "done".)
            ? <i key={i} className="seen" title={`${k.name}: things noticed when looking at it (they don't hold up "done")${k.detail ? `\n${k.detail}` : ""}`}><span>{k.name}</span></i>
            : <i key={i} className={k.ok ? "ok" : "bad"} title={`${k.name}: ${k.ok ? "passed" : "failed"}${k.detail ? `\n${k.detail}` : ""}`}>{k.ok ? <Check /> : <TriangleAlert />}<span>{k.name}</span></i>))}
        </span>
      )}
      {said && <span className="loop-verdict" title={saidTitle}>{said}</span>}
      {shots.length > 0 && (
        <span className="loop-shots">
          {shots.slice(0, 3).map((s) => <button type="button" key={s.name} className="cs-thumb loop-shot" title={`${s.of || s.name}\nClick to see it large`} onClick={() => onShot(s.name)}><img src={shotUrl(chatId, s.name)} alt={s.of || s.name} loading="lazy" draggable={false} /></button>)}
          {shots.length > 3 && <button type="button" className="loop-shot-more" title={`${shots.length - 3} more pictures of this round`} onClick={() => onShot(shots[3].name)}>+{shots.length - 3}</button>}
        </span>
      )}
    </li>
  );
}

/** A question it kept, answered in a line: the answer goes to the builder with its next round. */
function Reply({ chatId, about, onError }: { chatId: string; about: string; onError: (e: unknown) => void }) {
  const [text, setText] = useState(""), [state, setState] = useState<"" | "busy" | "told">("");
  const send = () => {
    const t = text.trim();
    if (!t || state === "busy") return;
    setState("busy");
    loopSay(chatId, `About your question “${about}”: ${t}`).then(() => { setText(""); setState("told"); }, (e) => { setState(""); onError(e); });
  };
  if (state === "told") return <small className="loop-told"><Check /> Told. It gets your answer with its next round. <button type="button" className="link-btn" onClick={() => setState("")}>Say more</button></small>;
  return (
    <span className="loop-reply">
      <input value={text} maxLength={2000} placeholder="Answer…" aria-label={`Your answer to: ${about}`} disabled={state === "busy"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <button type="button" className="btn small" disabled={!text.trim() || state === "busy"} title="It gets your answer with its next round (Enter)" onClick={send}>{state === "busy" ? <LoaderCircle className="spin" /> : "Answer"}</button>
    </span>
  );
}

/** A round's pictures, large: one at a time, with the next and the one before (the arrow keys too). */
function Shots({ chatId, shots, at, onAt, onClose }: { chatId: string; shots: { name: string; of: string; round: number }[]; at: number; onAt: (i: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const s = shots[at], go = (by: number) => onAt((at + by + shots.length) % shots.length);
  return (
    <dialog ref={dialog} className="dialog wide loop-shots-view" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (shots.length > 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); go(e.key === "ArrowLeft" ? -1 : 1); } }}>
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>Round {s.round}<small>{s.of || s.name}</small></h3>
          {shots.length > 1 && <>
            <button type="button" className="icon-btn" title="The picture before (left arrow)" onClick={() => go(-1)}><ChevronLeft /></button>
            <span className="loop-shots-n">{at + 1} of {shots.length}</span>
            <button type="button" className="icon-btn" title="The next picture (right arrow)" onClick={() => go(1)}><ChevronRight /></button>
          </>}
          <button type="button" className="icon-btn" title="Close" onClick={onClose}><X /></button>
        </div>
        <div className="loop-shots-pic"><img key={s.name} src={shotUrl(chatId, s.name)} alt={s.of || s.name} /></div>
      </div>
    </dialog>
  );
}
