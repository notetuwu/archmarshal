// Keep going, started: what the message box of a project's new chat shows once that mode is picked. A quiet row under
// the text with the limits as plain choices (rounds, time, who judges, quiet), remembered for the next time; and the
// line that says why a project can't have one.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, TriangleAlert, VolumeX, X } from "lucide-react";
import type { ModelList } from "../../shared/types";
import { alertsState, askAlerts, judgeOf, keepLoopOpts, type LoopOpts } from "./loop";

const ROUNDS = [6, 12, 20], HOURS = [1, 4, 8];

export function LoopStartRow({ models, model, opts, onOpts }: { models: ModelList; /** The model that builds. */ model: string; opts: LoopOpts; onOpts: (o: LoopOpts) => void }) {
  const set = (c: Partial<LoopOpts>) => { const next = { ...opts, ...c }; keepLoopOpts(next); onOpts(next); };
  const [alerts, setAlerts] = useState(alertsState);
  const judge = judgeOf(opts, models, model);
  return (
    <div className="loop-opts">
      <span className="loop-opt" title="How many rounds it may take at the most. A round: it builds, then what it built is checked and looked at. Auto: Archmarshal decides by the size of the task (a small one gets a few rounds, a big one more).">
        <span>Rounds</span>
        <span className="loop-seg" role="radiogroup" aria-label="Rounds at the most">{[0, ...ROUNDS].map((n) => <button type="button" key={n} role="radio" aria-checked={opts.maxRounds === n} className={opts.maxRounds === n ? "on" : ""} onClick={() => set({ maxRounds: n })}>{n || "auto"}</button>)}</span>
      </span>
      <span className="loop-opt" title="It stops after this much work at the latest (waiting for a busy model doesn't count)">
        <span className="loop-seg" role="radiogroup" aria-label="Time at the most">{HOURS.map((h) => <button type="button" key={h} role="radio" aria-checked={opts.maxMinutes === h * 60} className={opts.maxMinutes === h * 60 ? "on" : ""} onClick={() => set({ maxMinutes: h * 60 })}>{h} h</button>)}</span>
      </span>
      <JudgeMenu models={models} builder={model} value={judge} onChange={(id) => set({ judge: id })} />
      <button type="button" className={`loop-quiet${opts.quiet ? " on" : ""}`} aria-pressed={opts.quiet} onClick={() => set({ quiet: !opts.quiet })}
        title={opts.quiet ? "Quiet is on: it says only what's necessary, and what it says between its steps is folded away. Click to have it talk as usual." : "Quiet: have it say only what's necessary (it saves the model's memory for the work). Click to switch on."}>
        <VolumeX /><span>Quiet</span>
      </button>
      {alerts === "ask" && <button type="button" className="link-btn loop-alerts" title="Archmarshal then shows a notification on this computer when it's done, has stopped, or needs your OK, so you don't have to watch it. The browser asks you once." onClick={() => askAlerts().then(setAlerts)}>Tell me when it's done</button>}
    </div>
  );
}

/** Who gives the final verdict before it's called done: the model that builds, or another (a menu like the model's). */
function JudgeMenu({ models, builder, value, onChange }: { models: ModelList; builder: string; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false), [find, setFind] = useState(""), [up, setUp] = useState(true);
  const wrap = useRef<HTMLDivElement>(null);
  // (To whichever side has more room, as the model's menu; and the room it has, so it stays in the window.)
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect();
    const upward = r.top > window.innerHeight - r.bottom;
    setUp(upward);
    const room = Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120);
    menu.style.setProperty("--menu-room", `${room}px`);
    const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
    menu.style.setProperty("--menu-left", over > 0 ? `${-over}px` : "0px");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  const others = models.models.filter((m) => m.id !== builder), words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = others.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const picked = models.models.find((m) => m.id === value);
  const choose = (id: string) => { onChange(id); setOpen(false); setFind(""); };
  return (
    <div className="menu-wrap loop-judge-wrap" ref={wrap}>
      <button type="button" className={`loop-judge${open ? " open" : ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        title="Who gives the final verdict before it's called done. In between, its rounds are judged by the model that builds, in a fresh conversation each time. A second, stronger model is harder to fool.">
        <span>judged by</span> <b>{picked ? picked.name : "the same model"}</b><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {others.length > 8 && <input className="menu-find" autoFocus placeholder="Find a model…" value={find} onChange={(e) => setFind(e.target.value)} />}
          <div className="menu-list">
            {!words.length && <button type="button" role="option" aria-selected={!value} className={`menu-item${!value ? " on" : ""}`} onClick={() => choose("")}><span className="grow">The same model</span>{!value ? <Check className="tick" /> : <span className="tick" />}</button>}
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head"><span>{list[0].provider}</span><small>{list[0].local ? "on this computer" : "over the internet"}</small></div>
                  {list.map((m) => <button type="button" key={m.id} role="option" aria-selected={m.id === value} className={`menu-item${m.id === value ? " on" : ""}`} onClick={() => choose(m.id)}><span className="grow">{m.name}</span>{m.id === value ? <Check className="tick" /> : <span className="tick" />}</button>)}
                </div>
              );
            })}
            {!shown.length && !!words.length && <div className="menu-empty">No model matches.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** At the top of the box: this project can't have a chat that keeps going, and what to do about it (as the server
 *  says it; in our own words when it says nothing). */
export function LoopCant({ why, onClose }: { why: string; onClose: () => void }) {
  return (
    <div className="cp-usage loop-cant" role="alert">
      <TriangleAlert />
      {why.trim() ? <span><b>It can't be started here.</b> {why} Your message is still in the box.</span>
        : <span><b>This project's folder isn't under git yet</b> (or has nothing committed), so it can't be given the separate copy that Keep going works in and keeps its rounds in. In the folder, run <code>git init</code>, <code>git add -A</code> and <code>git commit -m "Start"</code>, or ask a chat of this project to, then send this again.</span>}
      <button type="button" title="Close" onClick={onClose}><X /></button>
    </div>
  );
}
