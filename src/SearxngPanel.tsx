// Settings → Web search: SearXNG on this computer, as steps: Docker installed → Docker running → SearXNG downloaded →
// running → answering searches. Each step shows done, busy, waiting or failed, with the one button that gets it
// further (set it up, start it). It follows a set-up or start running in the background until it's done. The trip
// planner's SearXNG panel, moved here.
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, Power, RefreshCw, TriangleAlert } from "lucide-react";
import { api, post } from "./api";

interface Info {
  installed: boolean; running: boolean; answering: boolean; container: string; docker: "missing" | "stopped" | "ok"; url: string; busy: boolean; platform: string;
  job: { action: "install" | "start" | "uninstall"; step: string; stage?: string; done: boolean; error?: string } | null;
}
type StepState = "done" | "active" | "todo" | "error";
const STEPS = [
  { stage: "docker-install", label: "Docker installed", hint: "Runs SearXNG in a sealed box" },
  { stage: "docker-start", label: "Docker running", hint: "Started when it's needed" },
  { stage: "pull", label: "SearXNG downloaded", hint: "About 200 MB, once" },
  { stage: "run", label: "SearXNG running", hint: "Only this computer can reach it" },
  { stage: "wait", label: "Answering searches", hint: "Apps search through it" },
];

/** Each step's state: from what's there now, or while a set-up or start runs, from where it has got to. */
function stepStates(s: Info): StepState[] {
  const there = [s.docker !== "missing", s.docker === "ok", !!s.container, s.running, s.answering];
  const job = s.job, at = job && job.action !== "uninstall" ? STEPS.findIndex((x) => x.stage === job.stage) : -1;
  if (job && !job.done && at >= 0) return STEPS.map((_, i) => (i < at ? "done" : i === at ? "active" : there[i] ? "done" : "todo"));
  if (job?.done && job.error && at >= 0) return STEPS.map((_, i) => (i < at ? "done" : i === at ? "error" : "todo"));
  return there.map((t) => (t ? "done" : "todo"));
}

export function SearxngPanel({ brand }: { brand: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState("");
  const started = useRef(false);
  const load = useCallback(() => api<Info>("/api/searxng").then((s) => { setInfo(s); setFailed(""); }).catch((e) => setFailed((e as Error).message)), []);
  const act = useCallback((action: "install" | "start" | "uninstall") => post<Info>(`/api/searxng/${action}`, {}).then(setInfo).catch((e) => setFailed((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  const busy = !!info?.busy;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1200);
    return () => clearInterval(timer);
  }, [busy, load]);
  // Set up but not running (Docker closed, after a restart of the computer): started straight away, once per showing.
  useEffect(() => {
    if (info && !started.current && !info.busy && info.installed && !info.answering && info.docker !== "missing" && !info.job?.error) { started.current = true; act("start"); }
  }, [info, act]);

  if (!info) return <p className="muted">{failed || "Checking Docker and SearXNG…"}</p>;
  const states = stepStates(info), job = info.job;
  let msg: React.ReactNode, button: React.ReactNode = null;
  if (busy) msg = <><span className="sx-spin" /> {job!.step}</>;
  else if (job?.error) {
    msg = <span className="warn"><TriangleAlert /> {job.error}</span>;
    button = <button className="btn small" onClick={() => act(info.installed ? "start" : "install")}><RefreshCw /> Try again</button>;
  } else if (info.answering) msg = <span className="sx-ok"><Check /> Ready at <code>{info.url}</code>: apps opened inside {brand} search the web through it.</span>;
  else if (info.installed) {
    msg = info.docker === "missing" ? "Docker is gone, so SearXNG can't run." : `Set up, but ${info.docker === "ok" ? "SearXNG" : "Docker"} isn't running.`;
    button = info.docker === "missing" ? <button className="btn primary small" onClick={() => act("install")}><Download /> Install Docker again</button>
      : <button className="btn primary small" onClick={() => act("start")}><Power /> Start Docker and SearXNG</button>;
  } else if (info.docker === "missing" && info.platform !== "win32") {
    msg = "Install Docker Desktop first, start it once, then set SearXNG up here.";
    button = <><a className="btn small" href="https://www.docker.com/products/docker-desktop/" target="_blank" rel="noreferrer"><Download /> Get Docker Desktop <ExternalLink /></a><button className="btn primary small" onClick={() => act("install")}>Set up SearXNG</button></>;
  } else {
    msg = info.docker === "missing" ? "Installs Docker Desktop (Windows asks for permission; a restart may be needed), then SearXNG." : "Docker is here: this only downloads and starts SearXNG.";
    button = <button className="btn primary small" onClick={() => act("install")}><Download /> Set up SearXNG</button>;
  }
  return <>
    <ol className="sx-steps">
      {STEPS.map((x, i) => (
        <li key={x.stage} className={states[i]}>
          <span className="sx-icon">{states[i] === "done" ? <Check /> : states[i] === "active" ? <span className="sx-spin" /> : states[i] === "error" ? <TriangleAlert /> : i + 1}</span>
          <b>{x.label}</b><small>{x.hint}</small>
        </li>
      ))}
    </ol>
    <div className="sx-foot">
      <span className="sx-msg">{msg}</span>
      {button}
      {!busy && info.installed && <button className="link-btn" title="Remove the container, its download and its settings" onClick={() => { if (confirm("Remove SearXNG from this computer? Docker stays.")) act("uninstall"); }}>Remove</button>}
    </div>
    {failed && <span className="warn">{failed}</span>}
  </>;
}
