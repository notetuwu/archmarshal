// Settings → Local models → Strata: Strata on this computer. Whether it's installed (and installing
// it, where that can be done from here), the model it serves, the models it has, getting one and running it. Strata
// serves one model at a time, so running one stops the one before.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, Pause, Play, RotateCw, Search, Square, Trash2, X } from "lucide-react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { api, post } from "./api";
import { formatNumber, formatTime } from "./i18n/format";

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
  const { t } = useTranslation("settings");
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
  if (plan === "asking") return <span className="muted small ctx-plan">{t("strata.ctxPlan.asking", { size: kTokens(context) })}</span>;
  const size = kTokens(plan.context), w = plan.warnings[0];
  if (!w) return <span className="muted small ctx-plan">{t("strata.ctxPlan.fine", { size, model: plan.model })}</span>;
  // (Past what the model was trained on, said short; Strata's own words are in the tooltip.)
  const trained = /trained on \((\d+)K\)/i.exec(w)?.[1];
  const text = trained ? t("strata.ctxPlan.stretched", { size, model: plan.model, trained }) : t("strata.ctxPlan.warning", { size, warning: w });
  return <span className="warn small ctx-plan" title={t("strata.ctxPlan.tip", { warnings: plan.warnings.join("\n") })}>{text}{plan.warnings.length > 1 ? ` ${t("strata.ctxPlan.more", { count: plan.warnings.length - 1 })}` : ""}</span>;
}
const gbs = (n: number) => formatNumber(n / 1e9, { minimumFractionDigits: n >= 1e10 ? 1 : 2, maximumFractionDigits: n >= 1e10 ? 1 : 2 });
/** A download's share as a percentage: one decimal under 10%. */
const pct = (p: number) => formatNumber(p / 100, { style: "percent", maximumFractionDigits: p < 10 ? 1 : 0, minimumFractionDigits: p < 10 ? 1 : 0 });
const left = (secs: number) => (secs >= 5400 ? i18n.t("settings:strata.left.hours", { hours: Math.floor(secs / 3600), minutes: Math.round((secs % 3600) / 60) }) : secs >= 90 ? i18n.t("settings:strata.left.minutes", { minutes: Math.round(secs / 60) }) : i18n.t("settings:strata.left.minute"));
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
  if (m.fit === "disk") return [i18n.t("settings:strata.fit.disk"), true];
  const card = madeFor(m.about);
  if (card && cardGb && card.min > cardGb) return [i18n.t("settings:strata.fit.bigger", { size: card.min }), true];
  if (m.fit === "tight") return [i18n.t("settings:strata.fit.tight"), true];
  if (m.fit === "slower") return [i18n.t("settings:strata.fit.slower"), true];
  if (m.fit !== "fits") return [m.fitWords, !!m.fitWords];
  return [card && cardGb ? (card.max >= cardGb ? i18n.t("settings:strata.fit.madeFor") : i18n.t("settings:strata.fit.fits")) : i18n.t("settings:strata.fit.runs"), false];
}
interface Plan { family: string; model: string; title: string; sizeGb: number; download: string; warnings: string[] }

/** `children`: the settings that belong to Strata itself (starting its last model, its address), under its status. */
export function StrataPanel({ onChanged, idle, children }: { onChanged: () => void; /** The setting "keep the model loaded", in minutes (0: always), as the page has it now. */ idle?: number; children?: ReactNode }) {
  const { t } = useTranslation("settings");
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

  if (!info) return <p className="muted">{t("strata.loading")}</p>;
  const act = async (work: () => Promise<unknown>) => { setNote(""); try { await work(); await load(); onChanged(); } catch (e) { setNote((e as Error).message); } };
  const job = info.job, working = job?.phase === "running", paused = job?.phase === "paused";
  const isJob = (family: string, model: string) => !!job && job.model.toLowerCase() === model.toLowerCase() && (!family || !job.family || job.family === family);
  const named = (id: string) => info.serving.some((n) => n.toLowerCase() === id.toLowerCase());
  /** The one running: the model whose name the server gives, else the one last started from here. */
  const isOn = (m: { id: string; family: string; model: string }) => info.running && (named(m.id) || (!info.models.some((x) => named(x.id)) && info.last.toLowerCase() === `${m.family}/${m.model}`.toLowerCase()));
  const run = (family: string, model: string) => act(() => post("/api/strata/run", { family, model }));
  const stop = () => act(() => post("/api/strata/stop", {}));
  const restart = () => act(() => post("/api/strata/restart", {}));

  /** Take a model away entirely: its files go from the disk and its settings with them. The files another model uses
   *  stay (its run config says which those are); the model running now is stopped first. */
  const away = (m: { id: string }) => (
    <button className="icon-btn" title={t("strata.deleteTip", { model: m.id })}
      disabled={!info.managed || working || paused}
      onClick={() => {
        if (!confirm(t("strata.deleteConfirm", { model: m.id }))) return;
        act(() => post<{ gone: number; bytes: number }>("/api/strata/remove", { id: m.id }).then((r) => setNote(t("strata.deleted", { size: gbs(r.bytes) }))));
      }}><Trash2 /></button>
  );

  /** Run (or get and run), or how far that is, for one model. */
  const Get = ({ family, model, have, extra }: { family: string; model: string; have: boolean; extra?: ReactNode }) => {
    if ((working || paused) && isJob(family, model)) return (
      <span className="pull"><i><em style={{ width: `${progress(job).pct ?? 3}%`, ...(paused ? { background: "var(--muted)" } : {}) }} /></i>
        <small title={job.line}>{((p) => (p != null ? (paused ? t("strata.pausedAt", { pct: pct(p) }) : pct(p)) : paused ? t("strata.paused") : t("strata.working")))(progress(job).pct)}</small>
        {paused
          ? <button className="icon-btn" title={t("strata.resumeTip")} onClick={() => run(job.family, job.model)}><Play /></button>
          : <button className="icon-btn" title={t("strata.pauseTip")} onClick={() => act(() => post("/api/strata/pause", {}))}><Pause /></button>}
        <button className="icon-btn" title={t("strata.cancelTip")} onClick={stop}><X /></button></span>
    );
    return <span className="row" style={{ flexWrap: "nowrap" }}>
      <button className="btn small" disabled={working || !info.managed} title={have ? t("strata.runTip") : t("strata.getTip")} onClick={() => run(family, model)}>{have ? <><Play /> {t("strata.run")}</> : <><Download /> {t("strata.get")}</>}</button>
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
      <span className={`state ${info.running ? "up" : info.installed ? "down" : ""}`}>{info.running ? (info.serving[0] ? t("strata.state.serving", { model: info.serving[0] }) : t("strata.state.running")) : working ? t("starting") : info.installed ? t("strata.state.idle") : t("strata.state.notInstalled")}</span>
      <small>{info.installed ? (info.version ? t("strata.versionAt", { version: info.version, url: info.url.replace(/^https?:\/\//, "") }) : info.url.replace(/^https?:\/\//, "")) : t("strata.about")}</small>
    </div>
    {!info.installed && (
      <div className="box inset">
        <b>{t("strata.install.title")}</b>
        <span className="muted">{t("strata.install.about")}</span>
        {info.install.canRun ? (
          <div className="row"><button className="btn primary small" disabled={info.install.phase === "running"} onClick={() => act(() => post("/api/strata/install", {}))}><Download /> {info.install.phase === "running" ? t("installing") : t("strata.install.title")}</button>
            <span className="muted" style={{ fontSize: ".88em" }}><Trans t={t} i18nKey="strata.install.runs" values={{ command: info.install.command }} components={{ code: <code /> }} /></span></div>
        ) : <span><Trans t={t} i18nKey="strata.install.manual" values={{ command: info.install.command }} components={{ code: <code /> }} /></span>}
        {info.install.phase === "running" && <pre className="log">{info.install.log.slice(-6).join("\n") || t("starting")}</pre>}
        {info.install.phase === "error" && <span className="warn">{info.install.error} <a href="https://github.com/Niko1221/Strata/releases/latest" target="_blank" rel="noreferrer">{t("strata.install.releases")} <ExternalLink /></a></span>}
      </div>
    )}

    {info.installed && <>
      {!info.managed && <span className="muted">{t("strata.remote")}</span>}
      {working && <small className="muted" title={job.file || undefined}>{job.file
        ? ((p) => (job.rate
          ? t("strata.download.rate", { done: gbs(p.of.done), total: gbs(p.of.total), rate: formatNumber(Math.round(job.rate / 1e6)), left: left((p.of.total - p.of.done) / job.rate) })
          : t("strata.download.plain", { done: gbs(p.of.done), total: gbs(p.of.total) })))(progress(job))
        : job.line || t("starting")}</small>}
      {paused && <small className="muted">{job.file ? ((p) => t("strata.download.pausedAt", { model: job.model, done: gbs(p.of.done), total: gbs(p.of.total) }))(progress(job)) : t("strata.download.paused", { model: job.model })}</small>}
      {job?.phase === "error" && job.error !== "Cancelled" && <span className="warn">{t("strata.failed", { model: job.model, error: job.error })}</span>}
    </>}
    {children}
    {info.running && info.managed && stopsAt > 0 && !working && <span className="muted small" title={t("strata.stopsTip")}>{stopsAt > Date.now() + 20_000 ? t("strata.stopsAt", { time: formatTime(stopsAt) }) : t("strata.stopsSoon")}</span>}
    {/* The setting was changed while a model runs: it still has the context it was started with. */}
    {info.running && info.managed && info.context > 0 && info.context !== info.wanted && !working && (
      <div className="row"><span className="muted small">{t("strata.ctxRunning", { size: kTokens(info.context) })}</span>
        {((m) => m && <button className="btn small" title={t("strata.ctxRestartTip")} onClick={() => run(m.family, m.model)}><RotateCw /> {t("strata.ctxRestart", { size: kTokens(info.wanted) })}</button>)(info.models.find(isOn))}</div>
    )}
    </div>

    {info.installed && <>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>{t("installed")} <b className="tab-n">{info.models.length}</b></button>
        <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>{t("strata.findTab")}</button>
      </div>
      {tab === "have" && <div className="box"><div className="rows">
        {info.models.map((m) => {
          const on = isOn(m), again = working && isJob(m.family, m.model);
          return (
            <div className="src" key={m.id}>
              <b>{m.id}</b>
              {on && !again ? <span className="row" style={{ flexWrap: "nowrap" }}><span className="state up">{t("strata.state.running")}</span>
                <button className="icon-btn" title={t("strata.restartTip")} disabled={!info.managed || working} onClick={restart}><RotateCw /></button>
                <button className="icon-btn" title={t("strata.stopTip")} disabled={!info.managed} onClick={stop}><Square /></button>
                {away(m)}</span>
                : <Get family={m.family} model={m.model} have extra={away(m)} />}
              <small className={m.problem ? "warn" : ""}>{m.problem || (again ? t("starting") : on ? t("strata.inMenu") : t("status.notRunning"))}</small>
            </div>
          );
        })}
        {!info.models.length && <div className="src"><span className="muted">{t("noneYet")}</span><button className="btn small" onClick={() => setTab("find")}>{t("strata.findTab")}</button></div>}
        {info.running && !info.models.some(isOn) && (
          <div className="src"><b>{info.serving[0] || t("strata.unnamed")}</b><span className="row" style={{ flexWrap: "nowrap" }}><span className="state up">{t("strata.state.running")}</span><button className="icon-btn" title={t("strata.stopTip")} disabled={!info.managed} onClick={stop}><Square /></button></span><small>{t("strata.startedElsewhere")}</small></div>
        )}
      </div></div>}

      {tab === "find" && <div className="box">
      <div className="search-box">
        <Search /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={info.catalogWhole ? t("strata.findPlaceholder") : t("strata.findQwenPlaceholder")} />
      </div>
      <div className="rows">
        {families.map((list) => {
          const f = list[0], shown = list.filter(matches), isOpen = open.includes(f.family) || words.length > 0 || ((working || paused) && job.family === f.family), sizes = list.map((m) => m.sizeGb).filter(Boolean);
          return (
            <div className="lib" key={f.family}>
              <div className="src">
                <b>{f.familyTitle}</b>
                <button className="link-btn" style={{ gridRow: "1 / span 2", gridColumn: 2 }} onClick={() => setOpen((all) => (all.includes(f.family) ? all.filter((x) => x !== f.family) : [...all, f.family]))}>{isOpen ? t("hideSizes") : t("sizes")}</button>
                <small>{[t("strata.family.sizes", { count: list.length }), sizes.length ? (sizes.length > 1 ? t("strata.family.range", { min: formatNumber(Math.min(...sizes), { maximumFractionDigits: 0 }), max: formatNumber(Math.max(...sizes), { maximumFractionDigits: 0 }) }) : t("strata.gb", { size: formatNumber(sizes[0], { maximumFractionDigits: 0 }) })) : "", list.some((m) => m.installed) ? t("installed") : ""].filter(Boolean).join(" · ")}</small>
              </div>
              {isOpen && shown.map((m) => (
                <div className="src size" key={m.id}>
                  <span>{m.model}</span>
                  {m.installed && !((working || paused) && isJob(m.family, m.model)) ? <span className="state up">{t("installed")}</span> : <Get family={m.family} model={m.model} have={false} />}
                  <small className={fitOf(m, info.gpu?.memGb || 0)[1] ? "warn" : ""}>{[m.sizeGb ? t("strata.download.size", { size: formatNumber(m.sizeGb, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : "", fitOf(m, info.gpu?.memGb || 0)[0], m.recommended ? t("strata.recommended") : "", m.experimental ? t("strata.experimental") : ""].filter(Boolean).join(" · ")}</small>
                  <small>{m.about}</small>
                </div>
              ))}
            </div>
          );
        })}
        {!families.length && <div className="src"><span className="muted">{t("strata.noMatch")}</span></div>}
      </div>

      {!info.catalogWhole && <>
        <span className="sub">{t("strata.other.title")}</span>
        <span className="muted">{t("strata.other.about")}</span>
        <form className="search-box" onSubmit={(e) => { e.preventDefault(); if (tModel) check(); }}>
          <Search /><input value={q} onChange={(e) => { setQ(e.target.value); setPlan(null); }} placeholder={t("strata.other.placeholder")} />
        </form>
        {plan === "loading" && <small className="muted">{t("strata.other.checking")}</small>}
        {plan && plan !== "loading" && (
          <div className="src">
            <b>{plan.title}</b><Get family={plan.family} model={plan.model} have={false} />
            <small>{[plan.sizeGb ? t("strata.gb", { size: formatNumber(plan.sizeGb, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : "", plan.download].filter(Boolean).join(" · ")}</small>
            {plan.warnings.map((w) => <small className="warn" key={w} style={{ whiteSpace: "normal" }}>{w}</small>)}
          </div>
        )}
      </>}
      </div>}
    </>}
    {note && <span className="warn">{note}</span>}
  </>;
}
