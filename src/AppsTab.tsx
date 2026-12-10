// Settings → Apps: the apps the chat can use. One is added by the address it runs at: it's asked who it is and what
// it would like from the portal (its manifest, shared/protocol.ts), and the person decides what it gets. An app runs
// on its own; the portal only talks to it.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Download, ExternalLink, Play, Plus, RotateCw, Search, Trash2, TriangleAlert } from "lucide-react";
import type { Manifest } from "../shared/protocol";
import type { AppEntry, AppInfo, SettingsView } from "../shared/types";
import { api, post, put } from "./api";
import { AppIcon } from "./icons";

const WANTS: Record<"models" | "gmail" | "drive" | "cloud", { label: string; what: string }> = {
  cloud: { label: "Reading your Google Cloud projects", what: "It can look at (never change) the Google Cloud projects of the account connected here with that: the trip planner reads your Gemini key's exact limits there." },
  drive: { label: "Your Google Drive", what: "It uses the Google account connected here with Drive, in place of a sign-in of its own. It can read and change the files in that Drive (not your mail)." },
  models: { label: "Your models and API keys", what: "It uses the models set up here in place of its own. It receives the API keys themselves." },
  gmail: { label: "Reading your Gmail", what: "It can read the connected accounts' mail (never send or change anything)." },
};
interface Check { url: string; manifest: Manifest | null; problem: string; local: boolean }
interface Props { brand: string; apps: AppInfo[]; entries: AppEntry[]; onSaved: (s: SettingsView) => void; /** An app came back from a restart: its page, if open, is loaded afresh. */ onRestarted: (id: string) => void }

/** An app the portal knows where to get (server/apps/catalog.ts). */
interface Known { id: string; name: string; description: string; icon: string; repo: string; url: string; dir: string; installed: boolean; added: boolean; job: { action: "install" | "update"; step: string; log: string[]; done: boolean; error?: string } | null }

/** The apps that can be installed from their GitHub page: downloaded, built, added to the list and started. */
function Catalog({ brand, onChanged }: { brand: string; onChanged: () => void }) {
  const [list, setList] = useState<Known[] | null>(null);
  const load = useCallback(() => api<Known[]>("/api/apps/catalog").then(setList).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const busy = !!list?.some((a) => a.job && !a.job.done);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  // While one installs: look every second; when it's done, the list of apps is read again (it was added).
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1000);
    return () => { clearInterval(timer); changed.current(); };
  }, [busy, load]);
  if (!list?.length) return null;
  const act = (a: Known, action: "install" | "update") => post<Known[]>(`/api/apps/catalog/${action}`, { id: a.id }).then(setList).catch(() => {});
  return <>
    <h2>From GitHub</h2>
    <div className="box">
      <p className="lead">{brand} downloads the app from its GitHub page into its own <code>data/apps</code> folder, builds it, adds it to your apps and starts it, in the background. Git and Node.js are needed for that.</p>
      <div className="rows">
        {list.map((a) => {
          const going = !!a.job && !a.job.done;
          return (
            <div className="src" key={a.id}>
              <b><AppIcon name={a.icon} /> {a.name}</b>
              <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
                {going ? <span className="muted"><span className="sx-spin" /> {a.job!.step}</span>
                  : a.installed ? <><span className="state up">installed</span><button className="btn small" onClick={() => act(a, "update")}><RotateCw /> Update</button></>
                  : a.added ? <span className="state up">in the list</span>
                  : <button className="btn primary small" onClick={() => act(a, "install")}><Download /> Install</button>}
              </span>
              <small>{a.description}</small>
              <small><a className="link-btn" href={a.repo} target="_blank" rel="noreferrer">{a.repo.replace("https://", "")} <ExternalLink /></a>{a.installed ? ` · in ${a.dir}` : a.added ? " · added from a copy of your own, so not installed or updated from here" : ""}</small>
              {going && a.job!.log.length > 0 && <pre className="log" style={{ gridColumn: "1 / -1" }}>{a.job!.log.join("\n")}</pre>}
              {a.job?.done && a.job.error && <span className="warn" style={{ gridColumn: "1 / -1", whiteSpace: "pre-wrap" }}><TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {a.job.error}</span>}
              {a.job?.done && !a.job.error && <span className="muted" style={{ gridColumn: "1 / -1" }}>{a.job.step}</span>}
            </div>
          );
        })}
      </div>
    </div>
  </>;
}

/** How an app is started when it isn't running: a command and its folder, and whether that happens with the portal.
 *  An app that says how it was started (its manifest) has that filled in, to be saved. */
function StartFold({ brand, app, entry, onSave }: { brand: string; app: AppInfo; entry: AppEntry; onSave: (start: AppEntry["start"]) => void }) {
  const [d, setD] = useState(entry.start || { cwd: app.launch?.cwd || "", command: app.launch?.command || "", auto: true });
  const changed = entry.start ? d.cwd !== entry.start.cwd || d.command !== entry.start.command || d.auto !== entry.start.auto : !!d.command.trim();
  return <>
    {!entry.start && app.launch && (
      <div className="row"><button className="btn small" onClick={() => onSave({ ...app.launch!, auto: true })}><Play /> Let {brand} start it</button>
        <span className="muted" style={{ fontSize: ".88em" }}>When {brand} starts and {app.name} isn't running, it's started in the background, the way it says it was started.</span></div>
    )}
    <details className="fold">
      <summary>{entry.start ? (entry.start.auto ? `Started with ${brand}` : "Started with the Start button") : "How it's started"}</summary>
      <span className="muted" style={{ fontSize: ".88em" }}>{brand} runs this command when {app.name} isn't running: in the background, with no window. What it prints is kept in <code>data/logs</code>.</span>
      <label className="field">Command<input value={d.command} onChange={(e) => setD({ ...d, command: e.target.value })} placeholder="node server.mjs" spellCheck={false} /></label>
      <label className="field">In this folder<input value={d.cwd} onChange={(e) => setD({ ...d, cwd: e.target.value })} placeholder="The app's folder" spellCheck={false} /></label>
      <label className="check"><input type="checkbox" checked={d.auto} onChange={(e) => setD({ ...d, auto: e.target.checked })} /> Start it when {brand} starts</label>
      <div className="row">
        <button className="btn small" disabled={!changed || !d.command.trim()} onClick={() => onSave({ cwd: d.cwd.trim(), command: d.command.trim(), auto: d.auto })}>Save</button>
        {entry.start && <button className="link-btn" onClick={() => onSave(undefined)}>Don't start it from here</button>}
      </div>
    </details>
  </>;
}

export function AppsTab({ brand, apps, entries, onSaved, onRestarted }: Props) {
  /** Apps found running on this computer that aren't in the list (null: not looked yet). */
  const [around, setAround] = useState<{ url: string; manifest: Manifest }[] | null>(null);
  const [looking, setLooking] = useState(false);
  /** Adding an app that says how it was started: whether the portal should start it from now on. */
  const [startToo, setStartToo] = useState(true);
  const [tab, setTab] = useState<"have" | "add">("have");
  /** The apps whose details are open (by address): closed, an app is one line. */
  const [open, setOpen] = useState<string[]>([]);
  /** After an install: the settings (the app was added to the list) are read again. */
  const refresh = useCallback(() => { api<SettingsView>("/api/settings").then(onSaved).catch(() => {}); }, [onSaved]);
  const look = async () => {
    setLooking(true); setNote("");
    try { setAround(await api<{ url: string; manifest: Manifest }[]>("/api/apps/find")); } catch (e) { setNote((e as Error).message); }
    setLooking(false);
  };
  const start = async (a: AppInfo) => {
    setRestarting(a.url); setNote(`Starting ${a.name}…`);
    try { const r = await post<{ version: string }>("/api/apps/start", { url: a.url }); setNote(`${a.name} is running${r.version ? ` (${r.version})` : ""}.`); onRestarted(a.id); }
    catch (e) { setNote((e as Error).message); }
    setRestarting("");
  };
  const [address, setAddress] = useState("");
  const [found, setFound] = useState<Check | null>(null);
  const [give, setGive] = useState({ models: false, gmail: false, drive: false, cloud: false });
  const [note, setNote] = useState("");
  const save = async (next: AppEntry[], done = "") => {
    setNote("");
    try { onSaved(await put<SettingsView>("/api/settings", { apps: next })); setNote(done); } catch (e) { setNote((e as Error).message); }
  };
  /** The app being restarted (its address). */
  const [restarting, setRestarting] = useState("");
  const restart = async (a: AppInfo) => {
    setRestarting(a.url); setNote(`Restarting ${a.name}… (it may build itself first)`);
    try {
      const r = await post<{ rebuilt: boolean; version: string }>("/api/apps/restart", { url: a.url });
      setNote(`${a.name} is running again${r.version ? ` (${r.version})` : ""}${r.rebuilt ? ", built afresh" : ""}.`);
      onRestarted(a.id);
    } catch (e) { setNote((e as Error).message); }
    setRestarting("");
  };
  const change = (url: string, patch: Partial<AppEntry>) => save(entries.map((e) => (e.url === url ? { ...e, ...patch } : e)));
  const check = async () => {
    setNote(""); setFound(null);
    try { setFound(await post<Check>("/api/apps/check", { url: address })); setGive({ models: false, gmail: false, drive: false, cloud: false }); } catch (e) { setNote((e as Error).message); }
  };
  const add = () => {
    if (!found?.manifest) return;
    const launch = found.local && startToo ? found.manifest.launch : undefined;
    save([...entries.filter((e) => e.url !== found.url), { url: found.url, enabled: true, grants: give, ...(launch ? { start: { ...launch, auto: true } } : {}) }], `${found.manifest.name} was added.`);
    setFound(null); setAddress(""); setAround((list) => list && list.filter((x) => x.url !== found.url)); setTab("have");
  };

  return <>
    <div className="tabs">
      <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>Your apps <b className="tab-n">{apps.length}</b></button>
      <button className={tab === "add" ? "on" : ""} onClick={() => setTab("add")}>Add an app</button>
    </div>
    {tab === "have" && apps.map((a) => {
      const entry = entries.find((e) => e.url === a.url), shown = a.tools.filter((t) => !t.hidden), key = a.url || a.id, isOpen = open.includes(key);
      const granted = entry ? (a.wants || []).filter((w) => entry.grants[w]).length : 0;
      return (
        <div className={`box app-card${isOpen ? " open" : ""}`} key={key}>
          <div className="box-head">
            <button className="app-fold" title={isOpen ? "Hide the details" : `What ${a.name} offers and what it may have`} onClick={() => setOpen((all) => (isOpen ? all.filter((x) => x !== key) : [...all, key]))}>{isOpen ? <ChevronDown /> : <ChevronRight />}<AppIcon name={a.icon} /> <b>{a.name}</b></button>
            <span className={`state ${a.running ? "up" : a.enabled ? "down" : ""}`}>{a.running ? `running${a.version ? ` · ${a.version}` : ""}` : a.problem}</span>
            <span className="fill" />
            {a.builtIn ? <span className="chip">part of {brand}</span> : <>
              {!a.running && a.enabled && entry?.start && <button className="icon-btn" disabled={!!restarting} title={`Start ${a.name} (runs: ${entry.start.command})`} onClick={() => start(a)}>{restarting === a.url ? <RotateCw className="spin" /> : <Play />}</button>}
              {a.restart && a.running && <button className="icon-btn" disabled={!!restarting} title={`Restart ${a.name}: it ends and starts again, picking up any update`} onClick={() => restart(a)}><RotateCw className={restarting === a.url ? "spin" : ""} /></button>}
              <label className="check muted" title={a.enabled ? `The chat can use ${a.name}. Untick to switch it off without removing it.` : `Switched off: the chat can't use ${a.name}.`}><input type="checkbox" checked={a.enabled} onChange={(e) => change(a.url, { enabled: e.target.checked })} /> On</label>
              <button className="icon-btn" title={`Remove ${a.name}`} onClick={() => { if (confirm(`Remove ${a.name} from ${brand}? The app itself and its data stay as they are.`)) save(entries.filter((e) => e.url !== a.url)); }}><Trash2 /></button>
            </>}
          </div>
          {!isOpen && <span className="muted small app-line">{[a.description, shown.length ? `${shown.length} tool${shown.length === 1 ? "" : "s"}` : "", (a.wants || []).length ? `${granted} of ${(a.wants || []).length} granted` : ""].filter(Boolean).join(" · ")}</span>}
          {isOpen && <>
          {a.description && <span>{a.description}</span>}
          {!a.builtIn && <span className="muted" style={{ fontSize: ".86em" }}>Runs at <code>{a.url}</code>{a.frameUrl ? ` · has a page, shown in ${brand} under Apps` : " · tools only"}</span>}
          {entry && (a.wants || []).length > 0 && (
            <div className="grants">
              {(a.wants || []).map((w) => (
                <label className="check" key={w}><input type="checkbox" checked={entry.grants[w]} onChange={(e) => change(a.url, { grants: { ...entry.grants, [w]: e.target.checked } })} />
                  <span>{WANTS[w].label} <span className="muted">{WANTS[w].what}</span></span></label>
              ))}
            </div>
          )}
          {entry && !a.builtIn && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(a.url) && <StartFold key={entry.start ? "set" : a.launch?.command || "none"} brand={brand} app={a} entry={entry} onSave={(s) => { const { start: _was, ...rest } = entry; save(entries.map((e) => (e.url === a.url ? (s ? { ...rest, start: s } : rest) : e)), s ? "Saved." : ""); }} />}
          {shown.length > 0 && (
            <details className="fold"><summary>{shown.length} tool{shown.length === 1 ? "" : "s"} for the chat</summary>
              <ul className="tool-list">{shown.map((t) => <li key={t.name}><code>{t.name}</code><span>{t.description}</span></li>)}</ul></details>
          )}
          </>}
        </div>
      );
    })}

    {tab === "add" && <>
    <h2>Running on this computer, or by its address</h2>
    <div className="box">
      <p className="lead">An app is a program of its own that speaks {brand}'s app protocol: start it, then have {brand} look for it, or give its address here. {brand} asks it what it offers and what it would like, and you decide what it gets.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); check(); }}>
        <input style={{ flex: 1, minWidth: 220 }} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="http://127.0.0.1:4100" spellCheck={false} />
        <button className="btn" disabled={!address.trim()}>Look</button>
      </form>
      <div className="row">
        <button className="btn small" disabled={looking} onClick={look}><Search /> {looking ? "Looking…" : "Look for apps running on this computer"}</button>
        {around && !around.length && <span className="muted" style={{ fontSize: ".88em" }}>Nothing found that isn't in the list. An app has to be running to be found.</span>}
      </div>
      {around && around.length > 0 && (
        <div className="rows">
          {around.map((x) => (
            <div className="src" key={x.url}>
              <b><AppIcon name={x.manifest.icon} /> {x.manifest.name}</b>
              <button className="btn small" onClick={() => { setFound({ url: x.url, manifest: x.manifest, problem: "", local: true }); setGive({ models: false, gmail: false, drive: false, cloud: false }); setStartToo(true); }}><Plus /> Add</button>
              <small>{x.url}{x.manifest.version ? ` · ${x.manifest.version}` : ""} · {x.manifest.description}</small>
            </div>
          ))}
        </div>
      )}
      {found && !found.manifest && <span className="warn"><TriangleAlert style={{ verticalAlign: "-0.15em" }} /> Nothing to add at {found.url}: {found.problem}.</span>}
      {found?.manifest && (
        <div className="box inset">
          <div className="box-head"><b><AppIcon name={found.manifest.icon} /> {found.manifest.name}</b>{found.manifest.version && <span className="muted">{found.manifest.version}</span>}</div>
          <span>{found.manifest.description}</span>
          <span className="muted" style={{ fontSize: ".9em" }}>{(found.manifest.tools || []).filter((t) => !t.hidden).length} tools for the chat{found.manifest.page ? ", and a page of its own" : ""}.</span>
          {!found.local && <span className="warn"><TriangleAlert style={{ verticalAlign: "-0.15em" }} /> This address isn't on this computer: what you ask it and what you grant it leave your machine.</span>}
          {(found.manifest.wants || []).length > 0 && <>
            <span className="sub">It would like</span>
            <div className="grants">
              {(found.manifest.wants || []).map((w) => (
                <label className="check" key={w}><input type="checkbox" checked={give[w]} onChange={(e) => setGive({ ...give, [w]: e.target.checked })} />
                  <span>{WANTS[w].label} <span className="muted">{WANTS[w].what}</span></span></label>
              ))}
            </div>
            <span className="muted" style={{ fontSize: ".88em" }}>Only tick these for an app you trust: it's a program on your computer, and a granted key can be used by it freely. You can change this later.</span>
          </>}
          {found.local && found.manifest.launch && <label className="check"><input type="checkbox" checked={startToo} onChange={(e) => setStartToo(e.target.checked)} />
            <span>Start it when {brand} starts <span className="muted">In the background, with the command it says it was started with: <code>{found.manifest.launch.command}</code></span></span></label>}
          <div className="row"><button className="btn primary small" onClick={add}><Plus /> Add {found.manifest.name}</button><button className="btn small" onClick={() => setFound(null)}>Not now</button></div>
        </div>
      )}
      <span className="muted" style={{ fontSize: ".88em" }}>Writing your own takes one small server: see <code>docs/apps.md</code> and the example in <code>examples/hello-app</code>.</span>
    </div>
    <Catalog brand={brand} onChanged={refresh} />
    </>}
    {note && <p className="muted" style={{ marginTop: 12 }}>{note}</p>}
  </>;
}
