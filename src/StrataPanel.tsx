// Settings → Local models → Strata: Strata on this computer. Whether it's installed (and installing
// it, where that can be done from here), the model it serves, the models it has, getting one and running it. Strata
// serves one model at a time, so running one stops the one before.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, Pause, Play, RotateCw, Search, Square, Trash2, X } from "lucide-react";
import { api, post } from "./api";

/** file, done, total, rate: the file downloading now, its bytes here and in all, and bytes a second. */
interface Job { family: string; model: string; phase: "running" | "paused" | "done" | "error"; line: string; pct: number | null; file: string; done: number; total: number; rate: number; /** Which of the model's files this is, the bytes of all of them here, and the whole download (0: not known). */ nth?: number; allDone?: number; allTotal?: number; log: string[]; error: string }
/** How far a job's download is. A model is several files got one after the other, so this is the whole download where
 *  Strata's list gives its size (a bar per file would fill up and start over), else the file's own. */
function progress(job: Job) {
  const all = job.file && job.allTotal && job.allDone != null ? { done: job.allDone, total: job.allTotal } : null, of = all || { done: job.done, total: job.total };
  return { all, of, pct: job.file ? Math.min(100, (of.done / of.total) * 100) : job.pct };
}
interface Install { phase: "idle" | "running" | "done" | "error"; log: string[]; error: string; command: string; canRun: boolean }
/** One model of Strata's catalog. fit: Strata's word for this computer (fits, tight, slower, disk). */
interface Model { family: string; familyTitle: string; model: string; id: string; about: string; sizeGb: number; fit: string; fitWords: string; installed: boolean; recommended: boolean; experimental: boolean }
interface Info {
  installed: boolean; version: string; running: boolean; serving: string[]; url: string; managed: boolean; gpu: { name: string; memGb: number } | null;
  /** The context the running model was started with (0: none running), and the one the settings ask for. */
  context: number; wanted: number;
  models: { id: string; problem: string; family: string; model: string }[]; catalog: Model[]; catalogWhole: boolean; last: string; job: Job | null; install: Install;
  /** When the running model is stopped if nobody uses it until then (0: it isn't), and after how many minutes unused that is. */
  stopsAt: number; idle: number;
}
/** A context size as people say it: 131072 is "128k". */
export const kTokens = (n: number) => (n >= 1048576 && n % 1048576 === 0 ? `${n / 1048576}M` : `${Math.round(n / 1024)}k`);

/** What Strata's plan says of a context size (server/strata.ts, contextPlan): only its warnings, as it gives no memory figures. */
interface CtxPlan { model: string; context: number; warnings: string[] }
const ctxPlans = new Map<number, CtxPlan | null>();
/** Whether Strata answered with a plan before (undefined: not asked yet). Without one (not installed, too old to plan)
 *  the line isn't there, not even "Asking…" for a moment. */
let ctxPlanning: boolean | undefined;
/** The line under the Context row: what Strata says of the chosen size before a model is started with it, asked a
 *  moment after the size last changed (a typed one is not asked on each key). Not there when Strata can't say. */
export function ContextPlan({ context }: { context: number }) {
  const [plan, setPlan] = useState<CtxPlan | null | "asking">(() => ctxPlans.get(context) ?? null);
  useEffect(() => {
    if (ctxPlans.has(context)) { setPlan(ctxPlans.get(context)!); return; }
    setPlan(ctxPlanning ? "asking" : null);
    let gone = false, slow: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      // (The first time it's not known whether Strata can plan: "Asking…" only once it takes a moment.)
      slow = setTimeout(() => { if (!gone && ctxPlanning !== false) setPlan("asking"); }, 300);
      post<{ plan: CtxPlan | null }>("/api/strata/context-plan", { context }).then((r) => {
        ctxPlans.set(context, r.plan);
        ctxPlanning = !!r.plan;
        if (!gone) { clearTimeout(slow); setPlan(r.plan); }
      }, () => { if (!gone) { clearTimeout(slow); setPlan(null); } });
    }, 600);
    return () => { gone = true; clearTimeout(timer); clearTimeout(slow); };
  }, [context]);
  if (!plan) return null;
  if (plan === "asking") return <span className="muted small ctx-plan">Asking Strata about {kTokens(context)}…</span>;
  const size = kTokens(plan.context), w = plan.warnings[0];
  if (!w) return <span className="muted small ctx-plan" title="Strata's plan (strata launch … --plan) says nothing of the card's memory, the RAM or the speed for this model; its start shows them.">{size} with {plan.model}: Strata sees no problem. It doesn't say before a start how much memory that takes.</span>;
  // (Past what the model was trained on, said short with what to pick instead; Strata's own words are in the tooltip.)
  const trained = /trained on \((\d+)K\)/i.exec(w)?.[1];
  return <span className="warn small ctx-plan" title={`Strata's plan says:\n${plan.warnings.join("\n")}`}>{size}: {trained ? `more than ${plan.model} was trained on (${trained}k), so Strata stretches it and answers may get less reliable. Pick ${trained}k or less.` : w}{plan.warnings.length > 1 ? ` (and ${plan.warnings.length - 1} more)` : ""}</span>;
}
const gbs = (n: number) => (n / 1e9).toFixed(n >= 1e10 ? 1 : 2);
const left = (secs: number) => (secs >= 5400 ? `${Math.floor(secs / 3600)} h ${Math.round((secs % 3600) / 60)} min` : secs >= 90 ? `${Math.round(secs / 60)} min` : "about a minute");
/** The graphics card a model's description says it is made for, in GB: "for a 12 to 16 GB graphics card", "for a card
 *  of 32 GB or more", "on 20+ GiB cards", "an NVIDIA card with 16 GB or more". max is Infinity for "or more". null
 *  when the description names none. */
function madeFor(about: string): { min: number; max: number } | null {
  const noun = "(?:graphics cards?|cards?|GPUs?)", gb = "\\s*Gi?B";
  const m = about.match(new RegExp(`(\\d+)(\\+)?(?:\\s*(?:to|-|–)\\s*(\\d+))?${gb}\\s+${noun}(\\s+or more)?`, "i"))
    || about.match(new RegExp(`${noun} (?:of|with) (\\d+)()()${gb}(\\s+or more)?`, "i"));
  // ("16% slower than Q2_0 on 12 GB cards" compares; it doesn't say what the model is made for.)
  if (!m || /\bthan\b[^;.]*$/i.test(about.slice(0, m.index))) return null;
  const min = Number(m[1]);
  return { min, max: m[2] || m[4] ? Infinity : Number(m[3]) || min };
}
/** How a model suits this computer, and whether that's a warning. Strata's own "fits" only means the model runs here,
 *  with whatever the graphics card can't hold kept in RAM (slower): so this goes by the card the model was made for,
 *  and without one says only that it runs. */
function fitOf(m: Model, cardGb: number): [text: string, warn: boolean] {
  if (m.fit === "disk") return ["not enough disk space", true];
  const card = madeFor(m.about);
  if (card && cardGb && card.min > cardGb) return [`made for ${card.min} GB cards: slower on yours`, true];
  if (m.fit === "tight") return ["tight on this computer", true];
  if (m.fit === "slower") return ["may run slower here", true];
  if (m.fit !== "fits") return [m.fitWords, !!m.fitWords];
  return [card && cardGb ? (card.max >= cardGb ? "made for your graphics card" : "fits your graphics card") : "runs on this computer", false];
}
interface Plan { family: string; model: string; title: string; sizeGb: number; download: string; warnings: string[] }

/** `children`: the settings that belong to Strata itself (starting its last model, its address), under its status. */
export function StrataPanel({ onChanged, idle, children }: { onChanged: () => void; /** The setting "keep the model loaded", in minutes (0: always), as the page has it now. */ idle?: number; children?: ReactNode }) {
  const [tab, setTab] = useState<"have" | "find">("have");
  const [info, setInfo] = useState<Info | null>(null);
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState<Plan | "loading" | null>(null);
  const [note, setNote] = useState("");
  /** The model browser: what's typed to narrow it, and the families open in it. */
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string[]>(["qwen4-35b-a3b"]);
  const load = useCallback(() => api<Info>("/api/strata").then(setInfo).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  // While a model is got or started, or Strata installs: look every second; when it's done, the model list is read again.
  const busy = !!info && (info.job?.phase === "running" || info.install.phase === "running");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1000);
    return () => { clearInterval(timer); onChanged(); };
  }, [busy, load, onChanged]);

  // When the model will be stopped for being unused moves on with every request, and with the setting: looked at now and then.
  const [stopsAt, setStopsAt] = useState(0);
  const running = !!info?.running;
  useEffect(() => {
    if (!running || !idle) { setStopsAt(0); return; }
    const look = () => api<{ stopsAt: number }>("/api/strata/now").then((n) => setStopsAt(n.stopsAt), () => {});
    const first = setTimeout(look, 700), timer = setInterval(look, 15_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [running, idle]);

  if (!info) return <p className="muted">Looking for Strata…</p>;
  const act = async (work: () => Promise<unknown>) => { setNote(""); try { await work(); await load(); onChanged(); } catch (e) { setNote((e as Error).message); } };
  const job = info.job, working = job?.phase === "running", paused = job?.phase === "paused";
  const isJob = (family: string, model: string) => !!job && job.model.toLowerCase() === model.toLowerCase() && (!family || !job.family || job.family === family);
  const named = (id: string) => info.serving.some((n) => n.toLowerCase() === id.toLowerCase());
  /** The one running: the model whose name the server gives, else the one last started from here. */
  const isOn = (m: { id: string; family: string; model: string }) => info.running && (named(m.id) || (!info.models.some((x) => named(x.id)) && info.last.toLowerCase() === `${m.family}/${m.model}`.toLowerCase()));
  const run = (family: string, model: string) => act(() => post("/api/strata/run", { family, model }));
  const stop = () => act(() => post("/api/strata/stop", {}));
  const restart = () => act(() => post("/api/strata/restart", {}));
  const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  /** Take a model away entirely: its files go from the disk and its settings with them. The files another model uses
   *  stay (its run config says which those are); the model running now is stopped first. */
  const away = (m: { id: string }) => (
    <button className="icon-btn" title={`Take ${m.id} away: its files go from the disk and its settings with them. The model running now is stopped first; the files other models use stay.`}
      disabled={!info.managed || working || paused}
      onClick={() => {
        if (!confirm(`Take ${m.id} away? Its files go from the disk and its settings with them, and the model running now is stopped first. The files other models use stay.`)) return;
        act(() => post<{ gone: number; bytes: number }>("/api/strata/remove", { id: m.id }).then((r) => setNote(`Taken away: ${r.gone} ${r.gone === 1 ? "thing" : "things"}, ${gbs(r.bytes)} GB.`)));
      }}><Trash2 /></button>
  );

  /** Run (or get and run), or how far that is, for one model. */
  const Get = ({ family, model, have, extra }: { family: string; model: string; have: boolean; extra?: ReactNode }) => {
    if ((working || paused) && isJob(family, model)) return (
      <span className="pull"><i><em style={{ width: `${progress(job).pct ?? 3}%`, ...(paused ? { background: "var(--muted)" } : {}) }} /></i>
        <small title={job.line}>{paused ? "Paused · " : ""}{((p) => (p != null ? `${p < 10 ? p.toFixed(1) : Math.round(p)}%` : paused ? "" : "Working…"))(progress(job).pct)}</small>
        {paused
          ? <button className="icon-btn" title="Resume: go on with the download from where it stopped" onClick={() => run(job.family, job.model)}><Play /></button>
          : <button className="icon-btn" title="Pause: stop downloading for now. What's here is kept, and resuming goes on from there (at most about half a gigabyte is fetched again)" onClick={() => act(() => post("/api/strata/pause", {}))}><Pause /></button>}
        <button className="icon-btn" title="Cancel: give the download up (the pieces already here stay on the disk, so getting the model again goes on from them)" onClick={stop}><X /></button></span>
    );
    return <span className="row" style={{ flexWrap: "nowrap" }}>
      <button className="btn small" disabled={working || !info.managed} title={have ? "Start this model. Strata serves one at a time: the one running now stops." : "Download this model, then start it"} onClick={() => run(family, model)}>{have ? <><Play /> Run</> : <><Download /> Get and run</>}</button>
      {extra}
    </span>;
  };

  // The browser: Strata's catalog a family at a time, narrowed by what's typed.
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (m: Model) => words.every((w) => `${m.familyTitle} ${m.family} ${m.model} ${m.about}`.toLowerCase().includes(w));
  // First the family being got now, then those with a model installed, then Qwen4 (the newest), then Strata's order.
  const rank = (list: Model[]) => ((working || paused) && job.family === list[0].family ? 0 : list.some((m) => m.installed) ? 1 : list[0].family.startsWith("qwen4") ? 2 : 3);
  const families = [...new Set(info.catalog.map((m) => m.family))].map((f) => info.catalog.filter((m) => m.family === f)).filter((list) => list.some(matches)).sort((a, b) => rank(a) - rank(b));

  const typed = q.trim().split(/\s+/).filter(Boolean), [tFamily, tModel] = typed.length > 1 ? typed : ["", typed[0] || ""];
  const check = () => { setNote(""); setPlan("loading"); post<Plan>("/api/strata/plan", { family: tFamily, model: tModel }).then(setPlan).catch((e) => { setPlan(null); setNote((e as Error).message); }); };

  return <>
    <div className="box">
    <div className="src">
      <b>Strata</b>
      <span className={`state ${info.running ? "up" : info.installed ? "down" : ""}`}>{info.running ? `serving ${info.serving[0] || "a model"}` : working ? "starting" : info.installed ? "installed, no model running" : "not installed"}</span>
      <small>{info.installed ? `${info.version ? `Version ${info.version} · ` : ""}${info.url.replace(/^https?:\/\//, "")} · one model at a time` : "Another way to run models on this computer. It runs Qwen4."}</small>
    </div>
    {!info.installed && (
      <div className="box inset">
        <b>Install Strata</b>
        <span className="muted">It installs into your own user folder, without administrator rights. The first model you get brings the part for your graphics card with it.</span>
        {info.install.canRun ? (
          <div className="row"><button className="btn primary small" disabled={info.install.phase === "running"} onClick={() => act(() => post("/api/strata/install", {}))}><Download /> {info.install.phase === "running" ? "Installing…" : "Install it now"}</button>
            <span className="muted" style={{ fontSize: ".88em" }}>Runs the command from Strata's page: <code>{info.install.command}</code></span></div>
        ) : <span>Run this in a terminal, then come back: <code>{info.install.command}</code></span>}
        {info.install.phase === "running" && <pre className="log">{info.install.log.slice(-6).join("\n") || "Starting…"}</pre>}
        {info.install.phase === "error" && <span className="warn">{info.install.error} <a href="https://github.com/Niko1221/Strata/releases/latest" target="_blank" rel="noreferrer">Strata's releases <ExternalLink /></a></span>}
      </div>
    )}

    {info.installed && <>
      {!info.managed && <span className="muted">Strata's address below is another computer: its models are started and stopped there.</span>}
      {working && <small className="muted">{job.file
        ? ((p) => `Downloading${job.nth ? ` file ${job.nth}` : ""}: ${gbs(p.of.done)} of ${gbs(p.of.total)} GB${p.all ? " in all" : ""}${job.rate ? ` · ${(job.rate / 1e6).toFixed(0)} MB/s · ${left((p.of.total - p.of.done) / job.rate)} left` : ""}${p.all ? ` · this file (${job.file}): ${gbs(job.done)} of ${gbs(job.total)} GB` : ` · ${job.file}`}. A model is several files, and each arrives in bursts of about half a gigabyte.`)(progress(job))
        : job.line || "Starting…"}</small>}
      {paused && <small className="muted">The download of {job.model} is paused{job.file ? ((p) => ` at ${gbs(p.of.done)} of ${gbs(p.of.total)} GB${p.all ? " in all" : ""}`)(progress(job)) : ""}. What's here is kept.</small>}
      {job?.phase === "error" && job.error !== "Cancelled" && <span className="warn">{job.model} didn't start: {job.error}</span>}
    </>}
    {children}
    {info.running && info.managed && stopsAt > 0 && !working && <span className="muted small" title="Counted from the last time anything asked the model something: a chat here, code mode, the trip planner. It is never stopped while it answers. Asking it again starts it (about 20 seconds).">{stopsAt > Date.now() + 20_000 ? `Stops at ${clock(stopsAt)} if unused.` : "Unused long enough: it stops within half a minute."}</span>}
    {/* The setting was changed while a model runs: it still has the context it was started with. */}
    {info.running && info.managed && info.context > 0 && info.context !== info.wanted && !working && (
      <div className="row"><span className="muted small">The running model still has a context of {kTokens(info.context)}; the setting is {kTokens(info.wanted)}.</span>
        {((m) => m && <button className="btn small" title="Stops the model and starts it again with the context that's set (about 20 seconds)" onClick={() => run(m.family, m.model)}><RotateCw /> Restart it with {kTokens(info.wanted)}</button>)(info.models.find(isOn))}</div>
    )}
    </div>

    {info.installed && <>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>Installed <b className="tab-n">{info.models.length}</b></button>
        <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>Get a model</button>
      </div>
      {tab === "have" && <div className="box"><div className="rows">
        {info.models.map((m) => {
          const on = isOn(m), again = working && isJob(m.family, m.model);
          return (
            <div className="src" key={m.id}>
              <b>{m.id}</b>
              {on && !again ? <span className="row" style={{ flexWrap: "nowrap" }}><span className="state up">running</span>
                <button className="icon-btn" title="Restart it: stops the model and starts it again, laid out anew on the memory that's free now (about 20 seconds). What it's answering is cut off." disabled={!info.managed || working} onClick={restart}><RotateCw /></button>
                <button className="icon-btn" title="Stop it (frees the graphics memory)" disabled={!info.managed} onClick={stop}><Square /></button>
                {away(m)}</span>
                : <Get family={m.family} model={m.model} have extra={away(m)} />}
              <small className={m.problem ? "warn" : ""}>{m.problem || (again ? "Starting…" : on ? "In the model menu under Strata" : "Not running · in the model menu, where picking it starts it")}</small>
            </div>
          );
        })}
        {!info.models.length && <div className="src"><span className="muted">None yet.</span><button className="btn small" onClick={() => setTab("find")}>Get a model</button></div>}
        {info.running && !info.models.some(isOn) && (
          <div className="src"><b>{info.serving[0] || "A model"}</b><span className="row" style={{ flexWrap: "nowrap" }}><span className="state up">running</span><button className="icon-btn" title="Stop it (frees the graphics memory)" disabled={!info.managed} onClick={stop}><Square /></button></span><small>Started outside these settings</small></div>
        )}
      </div></div>}

      {tab === "find" && <div className="box">
      <div className="search-box">
        <Search /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={info.catalogWhole ? "Everything Strata offers: qwen4, coder, 4-bit…" : "Qwen4's builds"} />
      </div>
      <div className="rows">
        {families.map((list) => {
          const f = list[0], shown = list.filter(matches), isOpen = open.includes(f.family) || words.length > 0 || ((working || paused) && job.family === f.family), sizes = list.map((m) => m.sizeGb).filter(Boolean);
          return (
            <div className="lib" key={f.family}>
              <div className="src">
                <b>{f.familyTitle}</b>
                <button className="link-btn" style={{ gridRow: "1 / span 2", gridColumn: 2 }} onClick={() => setOpen((all) => (all.includes(f.family) ? all.filter((x) => x !== f.family) : [...all, f.family]))}>{isOpen ? "Hide sizes" : "Sizes"}</button>
                <small>{[`${list.length} size${list.length === 1 ? "" : "s"}`, sizes.length ? `${Math.min(...sizes).toFixed(0)}${sizes.length > 1 ? ` to ${Math.max(...sizes).toFixed(0)}` : ""} GB` : "", list.some((m) => m.installed) ? "installed" : ""].filter(Boolean).join(" · ")}</small>
              </div>
              {isOpen && shown.map((m) => (
                <div className="src size" key={m.id}>
                  <span>{m.model}</span>
                  {m.installed && !((working || paused) && isJob(m.family, m.model)) ? <span className="state up">installed</span> : <Get family={m.family} model={m.model} have={false} />}
                  <small className={fitOf(m, info.gpu?.memGb || 0)[1] ? "warn" : ""}>{[m.sizeGb ? `${m.sizeGb.toFixed(1)} GB to download` : "", fitOf(m, info.gpu?.memGb || 0)[0], m.recommended ? "Strata's pick for this computer" : "", m.experimental ? "experimental" : ""].filter(Boolean).join(" · ")}</small>
                  <small>{m.about}</small>
                </div>
              ))}
            </div>
          );
        })}
        {!families.length && <div className="src"><span className="muted">Nothing in Strata's list matches.</span></div>}
      </div>

      {!info.catalogWhole && <>
        <span className="sub">Another model</span>
        <span className="muted">Strata's full list couldn't be read, so only Qwen4's builds are above. Anything else it runs can be got by its name.</span>
        <form className="search-box" onSubmit={(e) => { e.preventDefault(); if (tModel) check(); }}>
          <Search /><input value={q} onChange={(e) => { setQ(e.target.value); setPlan(null); }} placeholder="A size Strata runs (q2_0, iq3_xxs…), with its family first if several have it (qwen q2_0). Enter checks it" />
        </form>
        {plan === "loading" && <small className="muted">Asking Strata…</small>}
        {plan && plan !== "loading" && (
          <div className="src">
            <b>{plan.title}</b><Get family={plan.family} model={plan.model} have={false} />
            <small>{[plan.sizeGb ? `${plan.sizeGb.toFixed(1)} GB` : "", plan.download].filter(Boolean).join(" · ")}</small>
            {plan.warnings.map((w) => <small className="warn" key={w} style={{ whiteSpace: "normal" }}>{w}</small>)}
          </div>
        )}
      </>}
      </div>}
    </>}
    {note && <span className="warn">{note}</span>}
  </>;
}
