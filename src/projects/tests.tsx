// A project's tests as a step (shared/tests.ts, server/code/tests.ts). The head of a project's page has a button for
// them once a command is set (TestsButton): it opens to the last run and runs them again; the palette's "Run the
// project's tests" does the same. Under an answer that changed files, one quiet line says how they went (TestsLine),
// drawn as a step of the trail: it opens to the command and what it printed, and when they failed it offers to send
// the end of that to the chat. The command and the rest are set in a dialog (TestsDialog), from the project's menu.
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUp, Check, ChevronRight, FlaskConical, LoaderCircle, Play, Settings, Square, TriangleAlert, X } from "lucide-react";
import { failureText, SEND_BACK_MOST, TEST_MINUTES, type ProjectTests, type TestRun, type TestsState } from "../../shared/tests";
import { api, post } from "../api";
import { StepsOutput } from "../code/StepsCode";
import { howLong } from "../code/StepsDiff";
import { Projects } from "./runs";
import "./tests.css";

// ---- What the server says, shared by everything on the page that shows it ----------------------------------------------

type Entry = { state: TestsState | null; subs: Set<() => void>; timer: number; asking: boolean; again: boolean };
const entries = new Map<string, Entry>();
const keyOf = (project: string, chat = "") => `${project}|${chat}`;
const busy = (s: TestsState | null, chat?: string) => !!s?.running || !!(chat && s?.runs.some((r) => r.state === "running"));

/** Asks again; while something runs, again in a moment. */
function load(project: string, chat = "") {
  const k = keyOf(project, chat), e = entries.get(k);
  if (!e) return;
  if (e.asking) { e.again = true; return; }
  e.asking = true;
  clearTimeout(e.timer);
  api<TestsState>(`/api/projects/${project}/tests${chat ? `?chat=${encodeURIComponent(chat)}` : ""}`).then((s) => { e.state = s; for (const f of e.subs) f(); }, () => {}).finally(() => {
    e.asking = false;
    if (e.again) { e.again = false; load(project, chat); return; }
    if (e.subs.size && busy(e.state, chat)) e.timer = window.setTimeout(() => load(project, chat), 1200);
  });
}
/** Every view of a project's tests asks again (a run was started or stopped here). */
export function reloadTests(project: string) { for (const k of entries.keys()) if (k.startsWith(`${project}|`)) load(project, k.slice(project.length + 1)); }

/** A project's tests as the server has them (`chat`: with that chat's runs). `nudge`: asked again when it changes. */
export function useTests(project: string | undefined, chat?: string, nudge?: unknown): TestsState | null {
  const k = project ? keyOf(project, chat) : "";
  // (Asking again in a moment stops by itself once nobody shows it: see load.)
  const subscribe = useCallback((f: () => void) => {
    if (!k) return () => {};
    let e = entries.get(k);
    if (!e) { e = { state: null, subs: new Set(), timer: 0, asking: false, again: false }; entries.set(k, e); }
    e.subs.add(f);
    return () => { e!.subs.delete(f); };
  }, [k]);
  const state = useSyncExternalStore(subscribe, () => (k ? entries.get(k)?.state ?? null : null));
  useEffect(() => { if (project) load(project, chat); }, [project, chat, nudge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// ---- One run, as a step of the trail -----------------------------------------------------------------------------------

const MIN = (run: TestRun) => Math.round((run.ms || 0) / 60_000) || TEST_MINUTES;
/** What a run says on its line. */
function wordsOf(run: TestRun) {
  const took = run.ms != null ? ` (${howLong(run.ms)})` : "";
  switch (run.state) {
    case "running": return "Running the tests";
    case "passed": return `Tests passed${took}`;
    case "failed": return `Tests failed${took}`;
    case "timeout": return `Tests stopped after ${MIN(run)} min: they took too long`;
    case "stopped": return "Tests stopped";
    case "replaced": return "Tests stopped: a newer run took their place";
    default: return "The tests couldn't run";
  }
}
const failed = (run: TestRun) => run.state === "failed" || run.state === "timeout";

/** A run's line: how it went, opening to the command and what it printed. `onSend`: when they failed, the way to send
 *  the end of that to the chat. */
export function TestRunLine({ run, open: openFirst = false, onSend }: { run: TestRun; open?: boolean; onSend?: (text: string) => void }) {
  const [open, setOpen] = useState(openFirst);
  const [full, setFull] = useState<TestRun | null>(null);
  const [sending, setSending] = useState(false);
  const running = run.state === "running";
  useEffect(() => { if (openFirst) setOpen(true); }, [openFirst]);
  // What it printed is fetched when it's opened, and again while it runs.
  useEffect(() => {
    if (!open) return;
    let over = false, t = 0;
    const get = () => api<TestRun>(`/api/projects/${run.project}/tests/${run.id}`).then((r) => { if (!over) { setFull(r); if (r.state === "running") t = window.setTimeout(get, 1200); } }, () => {});
    get();
    return () => { over = true; clearTimeout(t); };
  }, [open, run.id, run.project, run.state]);
  const send = async () => {
    if (!onSend || sending) return;
    setSending(true);
    try { onSend(failureText(full?.id === run.id && full.output != null ? full : await api<TestRun>(`/api/projects/${run.project}/tests/${run.id}`))); } catch { /* not kept any more */ }
    setSending(false);
  };
  const note = run.auto ? `sent to the chat by itself (${run.auto.n} of ${run.auto.of})`
    : run.limit ? `not sent back again: it was sent by itself ${run.limit === 1 ? "once" : `${run.limit} times`} since your last message`
    : run.state === "error" || run.note ? run.note || "" : "";
  const bad = failed(run) || run.state === "error";
  return (
    <div className="trail steps-trail pj-tests-line">
      <div className={`trail-step steps-step k-run ${running ? "running now" : bad ? "error" : run.state === "passed" ? "done passed" : "done"}`}>
        <span className="trail-dot">{running ? <LoaderCircle className="spin" /> : bad ? <TriangleAlert /> : run.state === "passed" ? <Check /> : <FlaskConical />}</span>
        <div className="trail-body steps-body">
          <div className={`steps-line can${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)}>
            <button type="button" className="steps-head" aria-expanded={open} title={open ? "Fold this" : `Show the command (${run.command}) and what it printed`} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
              {running ? <span className="dots">{wordsOf(run)}</span> : wordsOf(run)}
            </button>
            <span className="steps-fill" />
            {onSend && failed(run) && !run.auto && (
              <button type="button" className="steps-btn quiet pj-tests-send" disabled={sending} title="Send the end of what the tests printed to the chat, as your next message, so it can fix what broke"
                onClick={(e) => { e.stopPropagation(); void send(); }}><ArrowUp /> Send the failures to the chat</button>
            )}
            <ChevronRight className="steps-chev" aria-hidden="true" />
          </div>
          {note && <small className="pj-tests-note">{note[0].toUpperCase() + note.slice(1)}.</small>}
          {open && <div className="steps-fold open"><div className="steps-more">
            <StepsOutput title={run.by === "hand" ? "Tests, run by hand" : "Tests, after the turn"} kind="run" command={run.command} output={full?.id === run.id ? full.output || "" : ""} live={running || full?.id !== run.id} />
          </div></div>}
        </div>
      </div>
    </div>
  );
}

// ---- Under an answer ---------------------------------------------------------------------------------------------------

/** Under an answer of a project's code chat: how the tests went after it (nothing when they didn't run). `at`: the
 *  answer's time (a run is the answer's whose time is the same, or within a few seconds: an answer written on this page
 *  has the page's time until the chat is read again). */
export function TestsLine({ chatId, at, onSay }: { chatId: string; at: number; onSay?: (text: string) => void }) {
  const { byChat, runs } = useContext(Projects);
  const project = byChat.get(chatId)?.project, run = runs[chatId];
  const s = useTests(project, chatId, `${run?.state}|${run?.since}`);
  // (The nearest answer's time: two answers can be only seconds apart, a failure sent back right after the one before.)
  const near = (s?.runs || []).filter((r) => r.answerAt != null && Math.abs(r.answerAt - at) <= 5000);
  const best = Math.min(...near.map((r) => Math.abs(r.answerAt! - at)));
  const mine = near.filter((r) => Math.abs(r.answerAt! - at) === best).at(-1);
  if (!mine) return null;
  return <TestRunLine run={mine} onSend={onSay} />;
}

// ---- The button in the project's head ------------------------------------------------------------------------------------

/** Starts the project's tests by hand (one still running is replaced). */
export async function runTests(project: string) {
  try { await post<TestRun>(`/api/projects/${project}/tests`, {}); } finally { reloadTests(project); }
}

/** In the project's head, once it has a test command: the last run (it opens to what it printed), Run or Stop, and the
 *  way to the settings. `show`: opened from outside (the palette's command), a new number each time. */
export function TestsButton({ project, tests, show, onSettings }: { project: string; tests: ProjectTests; show: number; onSettings: () => void }) {
  const s = useTests(project);
  const [open, setOpen] = useState(false);
  const [trouble, setTrouble] = useState("");
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { if (show) setOpen(true); }, [show]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!el.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  const last = s?.running || s?.last || null, running = !!s?.running;
  const run = () => { setTrouble(""); runTests(project).catch((e) => setTrouble((e as Error).message)); };
  const stop = () => { post(`/api/projects/${project}/tests/stop`, {}).finally(() => reloadTests(project)); };
  const said = running ? "The tests are running" : last ? wordsOf(last) : "The tests haven't run yet";
  return (
    <div className="menu-wrap pj-head-more" ref={el}>
      <button type="button" className={`icon-btn pj-tests-btn${open ? " on" : ""}${last && !running ? (last.state === "passed" ? " ok" : failed(last) || last.state === "error" ? " warn" : "") : ""}`}
        title={`The project's tests (${tests.command}): ${said}. Click to see what they printed, or to run them.`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {running ? <LoaderCircle className="spin" /> : <FlaskConical />}
      </button>
      {open && (
        <div className="menu down pj-pop right pj-tests-pop" role="dialog" aria-label="The project's tests">
          <div className="menu-head"><span>Tests</span><small title={tests.command}>{tests.command}</small></div>
          {last ? <TestRunLine key={last.id} run={last} open={failed(last)} /> : <p className="pj-tests-none">Not run yet. Run them here, or let them run after each turn that changed files (Settings).</p>}
          {trouble && <p className="pj-tests-none warn"><TriangleAlert /> {trouble}</p>}
          <div className="pj-tests-foot">
            <button type="button" className="btn small" title="The test command, and when they run by themselves" onClick={() => { setOpen(false); onSettings(); }}><Settings /> Settings</button>
            <span className="fill" />
            {running ? <button type="button" className="btn small" title="Stop the tests that are running" onClick={stop}><Square /> Stop</button>
              : <button type="button" className="btn small primary" title={`Run ${tests.command} in the project's folder`} onClick={run}><Play /> Run</button>}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- The settings ----------------------------------------------------------------------------------------------------------

/** The project's tests: the command, whether they run after a turn, whether failures go back by themselves and how
 *  often, the time limit. Saved with Save (a command half typed would be run). */
export function TestsDialog({ tests, error, onSave, onClose }: { tests?: ProjectTests; error: string; onSave: (t: ProjectTests | null) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const [command, setCommand] = useState(tests?.command || "");
  const [after, setAfter] = useState(!!tests?.afterTurn);
  const [back, setBack] = useState(tests?.sendBack || 0);
  const [times, setTimes] = useState(tests?.sendBack || 1);
  const [minutes, setMinutes] = useState(tests?.minutes || TEST_MINUTES);
  const save = () => onSave(command.trim() ? { command: command.trim(), afterTurn: after, sendBack: after && back ? times : 0, minutes } : null);
  return (
    <dialog ref={dialog} className="dialog pj-tests-set" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog-in" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="dialog-head"><h3>Tests</h3><button type="button" className="icon-btn" title="Close" onClick={onClose}><X /></button></div>
        <p className="muted pj-tests-say">A command that runs the project's tests, in its folder, as you would in a terminal. Only you set it here; the chats can't change it. Leave it empty to switch the tests off.</p>
        <label className="field"><span>Test command</span>
          <input className="pj-tests-cmd" value={command} spellCheck={false} placeholder="npm test" maxLength={1000} onChange={(e) => setCommand(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={after} disabled={!command.trim()} onChange={(e) => setAfter(e.target.checked)} /> Run the tests after a turn that changed files</label>
        <div className={`pj-tests-back${after && command.trim() ? "" : " off"}`}>
          <label className="check" title={`When they fail after a turn, the end of what they printed goes to the chat as the next message, so the model can fix what it broke. At most this many times for each message you send, so it can't go round forever.`}>
            <input type="checkbox" checked={!!back} disabled={!after || !command.trim()} onChange={(e) => setBack(e.target.checked ? times : 0)} /> Send failures back by itself, up to</label>
          <div className="seg" role="radiogroup" aria-label="How many times">
            {Array.from({ length: SEND_BACK_MOST }, (_, i) => i + 1).map((n) => <button key={n} type="button" role="radio" aria-checked={times === n} className={times === n ? "on" : ""} disabled={!after || !back || !command.trim()} onClick={() => { setTimes(n); setBack(n); }}>{n}</button>)}
          </div>
          <span className="muted">{times === 1 ? "time" : "times"}</span>
        </div>
        <div className="pj-tests-limit">
          <span>Stop them after</span>
          <div className="seg" role="radiogroup" aria-label="Time limit">
            {[1, 5, 15, 30].map((n) => <button key={n} type="button" role="radio" aria-checked={minutes === n} className={minutes === n ? "on" : ""} onClick={() => setMinutes(n)}>{n} min</button>)}
          </div>
        </div>
        {error && <div className="msg-error"><TriangleAlert /> <span>{error}</span></div>}
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary">Save</button>
        </div>
      </form>
    </dialog>
  );
}
