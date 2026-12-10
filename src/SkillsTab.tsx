// Settings → Skills: instructions for particular kinds of task, in the open "Agent Skills" form (a folder with a
// SKILL.md). The ones here with a switch each, and the ones a GitHub repository offers, to install with a click
// (server/skills.ts). The chat reads a skill when a request fits it (Agent mode).
import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, LoaderCircle, Plus, RefreshCw, Trash2, TriangleAlert, X } from "lucide-react";
import { api, post } from "./api";
import { SkillReader, type SkillRef } from "./SkillReader";
import { SkillsBrowse } from "./SkillsBrowse";

interface Skill { id: string; name: string; description: string; license: string; enabled: boolean; source: string; files: number; bytes: number; scripts: boolean }
interface View { skills: Skill[]; sources: string[]; defaultSource: string }
interface Offered { source: string; path: string; id: string; name: string; description: string; license: string; files: number; bytes: number; scripts: boolean; installed: boolean }

const size = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`);
const SCRIPTS = "It comes with scripts for a model that can run code. The chat here can't run anything: it follows the instructions and reads the scripts, so steps that need them may not work.";

export function SkillsTab({ brand, onChanged }: { brand: string; onChanged: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [tab, setTab] = useState<"have" | "browse" | "get">("have");
  const [source, setSource] = useState("");
  const [offered, setOffered] = useState<Offered[] | "loading" | null>(null);
  /** The skill being got (its path in the repository). */
  const [getting, setGetting] = useState("");
  const [adding, setAdding] = useState("");
  const [note, setNote] = useState("");
  /** The skill open to read (null: none). */
  const [reading, setReading] = useState<SkillRef | null>(null);
  const took = useCallback((v: View) => { setView(v); onChanged(); }, [onChanged]);

  useEffect(() => { api<View>("/api/skills").then((v) => { setView(v); setSource(v.defaultSource); if (!v.skills.length) setTab("browse"); }).catch((e) => setNote((e as Error).message)); }, []);
  const look = useCallback((from: string, fresh = false) => {
    setOffered("loading"); setNote("");
    api<{ skills: Offered[] }>(`/api/skills/catalog?source=${encodeURIComponent(from)}${fresh ? "&fresh=1" : ""}`).then((d) => setOffered(d.skills)).catch((e) => { setOffered(null); setNote((e as Error).message); });
  }, []);
  useEffect(() => { if (tab === "get" && source) look(source); }, [tab, source, look]);

  if (!view) return <p className="muted">{note || "Looking for skills…"}</p>;
  const act = async (work: () => Promise<View>) => { setNote(""); try { took(await work()); return true; } catch (e) { setNote((e as Error).message); return false; } };
  const install = async (s: Offered) => {
    setGetting(s.path || s.id);
    if (await act(() => post<View>("/api/skills/install", { source: s.source, path: s.path }))) setOffered((list) => (Array.isArray(list) ? list.map((x) => (x.path === s.path ? { ...x, installed: true } : x)) : list));
    setGetting("");
  };
  const addSource = async () => {
    const typed = adding.trim();
    if (!typed) return;
    setNote(`Looking at ${typed}…`);
    try {
      const v = await post<View>("/api/skills/sources", { add: typed });
      took(v); setAdding(""); setNote("");
      // (The one just added is the last in the list.)
      setSource(v.sources[v.sources.length - 1]);
    } catch (e) { setNote((e as Error).message); }
  };

  return <>
    <p className="lead">A skill is a set of instructions for one kind of task (writing a document a certain way, designing a page, building a spreadsheet). In Agent mode the chat reads the one that fits what you ask before it starts.</p>
    <div className="tabs">
      <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>Your skills <b className="tab-n">{view.skills.length}</b></button>
      <button className={tab === "browse" ? "on" : ""} onClick={() => setTab("browse")}>Browse</button>
      <button className={tab === "get" ? "on" : ""} onClick={() => setTab("get")}>From a repository</button>
    </div>

    {tab === "have" && <div className="box">
      <div className="rows">
        {view.skills.map((s) => (
          <div className="src" key={s.id}>
            <b><button className="skill-name" title={`Read ${s.name}`} onClick={() => setReading({ name: s.name, id: s.id })}>{s.name}</button>{s.scripts && <span className="chip warn" title={SCRIPTS} style={{ marginLeft: 8, fontWeight: 500 }}>instructions only</span>}</b>
            <span className="row end">
              <label className="check muted" title={s.enabled ? `The chat may use ${s.name}. Untick to keep it here but unused.` : `Switched off: the chat doesn't know about ${s.name}.`}>
                <input type="checkbox" checked={s.enabled} onChange={(e) => act(() => post<View>("/api/skills/enable", { id: s.id, on: e.target.checked }))} /> On</label>
              <button className="icon-btn" title={`Delete ${s.name} from this computer (you can get it again)`} onClick={() => { if (confirm(`Delete the skill ${s.name}? You can get it again.`)) act(() => post<View>("/api/skills/remove", { id: s.id })); }}><Trash2 /></button>
            </span>
            <small title={s.description}>{s.description || "It doesn't say what it is for."}</small>
            <small>{[s.source ? `from ${s.source}` : "put into data/skills by hand", `${s.files} file${s.files === 1 ? "" : "s"}`, size(s.bytes)].join(" · ")}</small>
          </div>
        ))}
        {!view.skills.length && <div className="src"><span className="muted">None yet.</span><button className="btn small" onClick={() => setTab("browse")}><Download /> Browse skills</button></div>}
      </div>
      {view.skills.length > 0 && <span className="muted small">Only the names and descriptions of the skills that are on are given to the model with every message; a skill's full text is read when it's used. Many skills switched on make every message a little longer.</span>}
    </div>}

    {reading && <SkillReader skill={reading} onClose={() => setReading(null)} />}
    {tab === "browse" && <SkillsBrowse onRead={setReading} onInstalled={() => api<View>("/api/skills").then(took).catch(() => {})} />}

    {tab === "get" && <>
      <div className="box">
        <div className="row">
          <span className="muted small">From</span>
          <div className="seg">
            {view.sources.map((s) => <button key={s} className={source === s ? "on" : ""} onClick={() => setSource(s)} title={`The skills in github.com/${s}`}>{s}</button>)}
          </div>
          <a className="link-btn" href={`https://github.com/${source}`} target="_blank" rel="noreferrer" title="Look at this repository on GitHub">GitHub <ExternalLink /></a>
          <span className="fill" />
          {source !== view.defaultSource && <button className="icon-btn" title={`Take ${source} off this list (its installed skills stay)`} onClick={() => act(() => post<View>("/api/skills/sources", { remove: source })).then(() => setSource(view.defaultSource))}><X /></button>}
          <button className="icon-btn" title="Ask GitHub for the list again" disabled={offered === "loading"} onClick={() => look(source, true)}><RefreshCw className={offered === "loading" ? "spin" : ""} /></button>
        </div>
        <div className="rows">
          {offered === "loading" && <div className="src"><span className="muted"><LoaderCircle className="spin" /> Asking GitHub what {source} offers…</span></div>}
          {Array.isArray(offered) && offered.map((s) => (
            <div className="src" key={s.path || s.id}>
              <b><button className="skill-name" title={`Read ${s.name} before installing it`} onClick={() => setReading({ name: s.name, source: s.source, path: s.path })}>{s.name}</button>{s.scripts && <span className="chip warn" title={SCRIPTS} style={{ marginLeft: 8, fontWeight: 500 }}>instructions only</span>}</b>
              {s.installed ? <span className="state up">installed</span>
                : <button className="btn small" disabled={!!getting} onClick={() => install(s)}>{getting === (s.path || s.id) ? <><LoaderCircle className="spin" /> Getting…</> : <><Download /> Install</>}</button>}
              <small title={s.description}>{s.description || "It doesn't say what it is for."}</small>
              <small>{[`${s.files} file${s.files === 1 ? "" : "s"}`, size(s.bytes), /license/i.test(s.license) && s.license.length > 20 ? "its licence comes with it" : s.license].filter(Boolean).join(" · ")}</small>
            </div>
          ))}
          {Array.isArray(offered) && !offered.length && <div className="src"><span className="muted">This repository has no skills.</span></div>}
        </div>
      </div>

      <h2>Another place</h2>
      <div className="box">
        <span className="muted">Any public GitHub repository that holds skills (folders with a <code>SKILL.md</code>). A skill is text the model follows, so only add places you trust.</span>
        <form className="row" onSubmit={(e) => { e.preventDefault(); addSource(); }}>
          <input style={{ flex: 1, minWidth: 220 }} value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="owner/name, or the repository's address" spellCheck={false} />
          <button className="btn" disabled={!adding.trim()}><Plus /> Add</button>
        </form>
        <span className="muted small">A skill of your own works too: put its folder into {brand}'s <code>data/skills</code> folder.</span>
      </div>
    </>}
    {note && <p className="warn" style={{ marginTop: 12 }}><TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {note}</p>}
  </>;
}
