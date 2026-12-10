// Settings → Local models → Ollama: Ollama on this computer. Whether it's installed and running (and installing it,
// where that can be done from here), the graphics card, the models installed, models from ollama.com that fit this
// card, a search of its library, and downloads with their progress. The trip planner's local-model manager, moved here.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Cpu, Download, ExternalLink, Play, Search, Trash2, X } from "lucide-react";
import { api, post } from "./api";

interface Pull { name: string; status: string; total: number; completed: number; error?: string; done: boolean }
interface Install { phase: "idle" | "running" | "done" | "error"; log: string[]; error: string; command: string; canRun: boolean }
interface Info { installed: boolean; running: boolean; version: string; gpu: { name: string; memGb: number; unified?: boolean } | null; url: string; models: { name: string; size: number; params: string; quant: string; loaded: boolean }[]; pulls: Pull[]; install: Install }
interface Rec { model: string; tag: string; sizeGb: number; context: string; caps: string[]; description: string }
interface Lib { name: string; description: string; caps: string[]; sizes: string[]; downloads: number; cloudOnly: boolean }
interface Tag { name: string; sizeGb: number; context: string }

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(bytes > 10 * 1024 ** 3 ? 0 : 1)} GB`;
const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

/** `children`: the settings that belong to Ollama itself (starting by itself, its address), shown under its status. */
export function OllamaPanel({ onChanged, children }: { onChanged: () => void; children?: ReactNode }) {
  const [tab, setTab] = useState<"have" | "fit" | "find">("have");
  const [info, setInfo] = useState<Info | null>(null);
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Lib[] | null>(null);
  const [tags, setTags] = useState<Record<string, Tag[] | "loading">>({});
  const [note, setNote] = useState("");
  const load = useCallback(() => api<Info>("/api/ollama").then(setInfo).catch(() => {}), []);
  useEffect(() => { load(); api<{ models: Rec[] }>("/api/ollama/recommend").then((r) => setRecs(r.models)).catch(() => setRecs([])); }, [load]);

  // While something downloads or Ollama installs: look every second; when it's done, the model list is read again.
  const busy = !!info && (info.pulls.some((p) => !p.done) || info.install.phase === "running");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1000);
    return () => { clearInterval(timer); onChanged(); };
  }, [busy, load, onChanged]);

  if (!info) return <p className="muted">Looking for Ollama…</p>;
  const have = new Set(info.models.map((m) => m.name));
  const pullOf = (name: string) => info.pulls.find((p) => p.name === name);
  const act = async (work: () => Promise<unknown>) => { setNote(""); try { await work(); await load(); onChanged(); } catch (e) { setNote((e as Error).message); } };
  const pull = (name: string) => act(() => post("/api/ollama/pull", { name }));
  const fits = (sizeGb: number) => !info.gpu || sizeGb + Math.max(2.5, sizeGb * 0.15) <= (info.gpu.unified ? info.gpu.memGb * 0.65 : info.gpu.memGb);

  /** Install, or its progress, or that it's there. */
  const Get = ({ name }: { name: string }) => {
    const p = pullOf(name);
    if (p && !p.done) return (
      <span className="pull"><i><em style={{ width: `${p.total ? (p.completed / p.total) * 100 : 3}%` }} /></i>
        <small>{p.status}{p.total ? ` ${Math.round((p.completed / p.total) * 100)}%` : ""}</small>
        <button className="icon-btn" title="Cancel" onClick={() => act(() => post("/api/ollama/cancel", { name }))}><X /></button></span>
    );
    if (have.has(name)) return <span className="state up">installed</span>;
    return <span className="row" style={{ flexWrap: "nowrap" }}>{p?.error && <small className="warn">{p.error}</small>}<button className="btn small" disabled={!info.running} onClick={() => pull(name)}><Download /> Install</button></span>;
  };

  return <>
    <div className="box">
    <div className="src">
      <b>Ollama</b>
      <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
        <span className={`state ${info.running ? "up" : info.installed ? "down" : ""}`}>{info.running ? `running${info.version ? ` · ${info.version}` : ""}` : info.installed ? "installed, not running" : "not installed"}</span>
        {info.installed && !info.running && <button className="btn small" title="Start Ollama now" onClick={() => act(() => post("/api/ollama/start", {}))}><Play /> Start</button>}
      </span>
      <small>{info.gpu ? <><Cpu style={{ verticalAlign: "-0.15em" }} /> {info.gpu.name} · {info.gpu.memGb} GB</> : "No graphics card found (models run on the processor: slow, pick small ones)"}</small>
    </div>
    {!info.installed && (
      <div className="box inset">
        <b>Install Ollama</b>
        <span className="muted">It runs AI models on your own computer: free, private, no account.</span>
        {info.install.canRun ? (
          <div className="row"><button className="btn primary small" disabled={info.install.phase === "running"} onClick={() => act(() => post("/api/ollama/install", {}))}><Download /> {info.install.phase === "running" ? "Installing…" : "Install it now"}</button>
            <span className="muted" style={{ fontSize: ".88em" }}>Runs the command from ollama.com: <code>{info.install.command}</code></span></div>
        ) : <span>Run this in a terminal, then come back: <code>{info.install.command}</code></span>}
        {info.install.phase === "running" && <pre className="log">{info.install.log.slice(-6).join("\n") || "Starting…"}</pre>}
        {info.install.phase === "error" && <span className="warn">{info.install.error} <a href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com/download <ExternalLink /></a></span>}
      </div>
    )}

    {children}
    </div>

    {info.running && <>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>Installed <b className="tab-n">{info.models.length}</b></button>
        {recs !== null && recs.length > 0 && <button className={tab === "fit" ? "on" : ""} onClick={() => setTab("fit")}>Fits your graphics card</button>}
        <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>Find a model</button>
      </div>
      {tab === "have" && <div className="box"><div className="rows">
        {info.models.map((m) => (
          <div className="src" key={m.name}>
            <b>{m.name}</b>
            <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
              {m.loaded && <span className="state up">loaded</span>}
              <button className="icon-btn" title={`Delete ${m.name} (frees ${gb(m.size)})`} onClick={() => { if (confirm(`Delete ${m.name}? It frees ${gb(m.size)}; you can install it again.`)) act(() => api("/api/ollama/model", { method: "DELETE", body: JSON.stringify({ name: m.name }) })); }}><Trash2 /></button>
            </span>
            <small>{[gb(m.size), m.params, m.quant].filter(Boolean).join(" · ")}</small>
          </div>
        ))}
        {!info.models.length && <div className="src"><span className="muted">None yet.</span><button className="btn small" onClick={() => setTab(recs?.length ? "fit" : "find")}>Find a model</button></div>}
        {info.pulls.filter((p) => !have.has(p.name) && !p.done).map((p) => <div className="src" key={p.name}><b>{p.name}</b><Get name={p.name} /><small>downloading</small></div>)}
      </div></div>}

      {tab === "fit" && recs !== null && recs.length > 0 && <div className="box">
        <div className="rows">
          {recs.map((r) => (
            <div className="src" key={r.tag}>
              <b>{r.tag}</b><Get name={r.tag} />
              <small>{[`${r.sizeGb} GB`, r.context && `${r.context} context`, r.caps.join(", ")].filter(Boolean).join(" · ")}</small>
              <small>{r.description}</small>
            </div>
          ))}
        </div>
      </div>}

      {tab === "find" && <div className="box">
      <form className="search-box" onSubmit={(e) => { e.preventDefault(); setFound(null); setNote(""); api<Lib[]>(`/api/ollama/library?q=${encodeURIComponent(q)}`).then(setFound).catch((err) => { setFound([]); setNote((err as Error).message); }); }}>
        <Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="qwen, gemma, vision… or an exact name like qwen3.8:9b" />
      </form>
      {/^[\w.\-/]+:[\w.\-]+$/.test(q.trim()) && <div className="src"><b>{q.trim()}</b><Get name={q.trim()} /><small>Install by its exact name</small></div>}
      {found && (
        <div className="rows">
          {found.filter((m) => !m.cloudOnly).slice(0, 12).map((m) => {
            const t = tags[m.name];
            return (
              <div className="lib" key={m.name}>
                <div className="src">
                  <b>{m.name}</b>
                  <button className="link-btn" style={{ gridRow: "1 / span 2", gridColumn: 2 }} onClick={() => { if (t) return setTags(({ [m.name]: _gone, ...rest }) => rest); setTags((x) => ({ ...x, [m.name]: "loading" })); api<Tag[]>(`/api/ollama/tags?model=${encodeURIComponent(m.name)}`).then((list) => setTags((x) => ({ ...x, [m.name]: list }))).catch(() => setTags((x) => ({ ...x, [m.name]: [] }))); }}>{t ? "Hide sizes" : "Sizes"}</button>
                  <small>{[m.caps.join(", "), m.sizes.join(" "), `${count(m.downloads)} downloads`].filter(Boolean).join(" · ")}</small>
                  <small>{m.description}</small>
                </div>
                {t === "loading" && <small className="muted">Looking up its sizes…</small>}
                {Array.isArray(t) && (t.length ? t.filter((x) => !/:latest$/.test(x.name) && !x.name.split(":")[1].includes("-")).map((x) => (
                  <div className="src size" key={x.name}><span>{x.name}</span><Get name={x.name} /><small className={fits(x.sizeGb) ? "" : "warn"}>{x.sizeGb} GB{x.context ? ` · ${x.context} context` : ""}{fits(x.sizeGb) ? "" : " · too big for your graphics card"}</small></div>
                )) : <small className="muted">No sizes found.</small>)}
              </div>
            );
          })}
          {!found.length && !note && <div className="src"><span className="muted">Nothing found.</span></div>}
        </div>
      )}
      {!found && <span className="muted small">Search the library at ollama.com, or type a model's exact name (qwen3.8:9b) to install it.</span>}
      </div>}
    </>}
    {note && <span className="warn">{note}</span>}
  </>;
}
