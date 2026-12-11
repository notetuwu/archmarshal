// Settings → Updates: the version that runs, a newer one on GitHub and installing it (only the installed app updates
// itself, server/update.ts), and what changed in each version (read from the git history when the page was built).
import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, LoaderCircle, RefreshCw, RotateCw, TriangleAlert } from "lucide-react";
import changelog from "virtual:changelog";
import type { UpdateState } from "../shared/update";
import { api, post, put } from "./api";

const RELEASES = "https://github.com/notetuwu/archmarshal/releases";
const mb = (n: number) => `${(n / 1e6).toFixed(n < 10e6 ? 1 : 0)} MB`;

export function UpdatesPage({ brand }: { brand: string }) {
  const [s, setS] = useState<UpdateState | null>(null);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const busy = s?.status.phase === "downloading" || s?.status.phase === "installing";

  useEffect(() => { api<UpdateState>("/api/update").then(setS, (e) => setError((e as Error).message)); }, []);
  // While it installs, it follows along; once the server is back as another version, the page is the new one. Gone
  // for two minutes and not back: the new version didn't start here, and the page says so instead of waiting on.
  useEffect(() => {
    if (!busy || !s) return;
    const was = s.version;
    let gone = 0;
    const t = setInterval(async () => {
      try {
        const now = await api<UpdateState>("/api/update");
        gone = 0;
        if (now.version !== was) { location.reload(); return; }
        setS(now);
      } catch {
        if (!gone) gone = Date.now();
        else if (Date.now() - gone > 120_000) {
          clearInterval(t);
          setS((o) => (o ? { ...o, status: { ...o.status, phase: "error", error: "the new version didn't come back in this window. Start Archmarshal again; if it's still the old version, logs/update.log in its data folder says why." } } : o));
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [busy, s?.version]);

  const act = async (fn: () => Promise<UpdateState>) => {
    setAsking(true); setError("");
    try { setS(await fn()); } catch (e) { setError((e as Error).message); } finally { setAsking(false); }
  };
  const info = s?.info, st = s?.status;

  return <>
    <p className="lead">The version that runs, and what changed in each.</p>
    <div className="box">
      <div className="box-head">
        <b>{brand} {s?.version || ""}</b>
        {info?.newer ? <span className="chip warn">{info.latest} is out</span> : info ? <span className="chip ok">up to date</span> : null}
        <span className="fill" />
        {s?.packaged && <button className="icon-btn" title="Ask GitHub now whether there's a newer version" disabled={asking || busy} onClick={() => act(() => post<UpdateState>("/api/update/check", {}))}>
          {asking ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>}
      </div>
      {!s && !error && <span className="muted dots">Looking</span>}
      {s && !s.packaged && <span className="muted">This copy runs from its folder, so it's updated with git (and the built copy with its Rebuild button). The installed app updates itself here.</span>}
      {s?.packaged && !info && !s.error && <span className="muted">Not asked yet.</span>}
      {s?.packaged && s.error && <span className="muted"><TriangleAlert /> {s.error}</span>}
      {info && !info.newer && <span className="muted"><CheckCircle2 /> This is the newest version.</span>}
      {info?.newer && !busy && st?.phase !== "error" && (info.mode !== "manual"
        ? <div className="row">
            <button className="btn primary small" onClick={() => act(() => post<UpdateState>("/api/update/install", {}))}><RotateCw /> Update to {info.latest}</button>
            <span className="muted small">It downloads{info.asset?.size ? ` ${mb(info.asset.size)}` : ""}, closes, and opens again as {info.latest}. Chats that are working are stopped.</span>
          </div>
        : <div className="row"><a className="btn small" href={info.notesUrl} target="_blank" rel="noreferrer"><ExternalLink /> Download {info.latest}</a>
            <span className="muted small">This copy can't replace itself where it is: download and install the new one.</span></div>)}
      {busy && st && <div className="bar">
        <span>{st.phase === "installing" ? "Installing…" : "Downloading…"}</span>
        <i><em style={{ width: `${st.total ? Math.min(100, (st.received / st.total) * 100) : st.phase === "installing" ? 100 : 0}%` }} /></i>
        <b>{st.phase === "installing" ? "" : st.total ? `${Math.round((st.received / st.total) * 100)}%` : mb(st.received)}</b>
      </div>}
      {st?.phase === "error" && <span className="msg-error"><TriangleAlert /> The update didn't go through: {st.error}</span>}
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
      {s?.packaged && <label className="check" title="Once an hour, while it runs. Nothing is installed without you pressing Update.">
        <input type="checkbox" checked={s.auto} onChange={(e) => act(() => put<UpdateState>("/api/update/auto", { auto: e.target.checked }))} /> Look for a new version by itself</label>}
      {info?.notesUrl && <a className="link-btn" href={RELEASES} target="_blank" rel="noreferrer">All versions on GitHub <ExternalLink /></a>}
    </div>

    <h2>What's new</h2>
    {!changelog.length && <div className="box"><span className="muted">No versions yet: the changes of each release show here.</span></div>}
    {changelog.map((r, i) => (
      <details className="box upd-release" key={r.version} open={i === 0}>
        <summary className="box-head"><b>{r.version}</b>{r.version === s?.version && <span className="chip">this one</span>}<span className="fill" /><span className="muted small">{r.date}</span></summary>
        {r.changes.length ? r.changes.map((c, j) => (
          <div className="upd-change" key={j}>
            <b>{c.subject}</b>
            {c.intro && <span className="muted">{c.intro}</span>}
            {c.groups.map((g, k) => <div key={k}>{g.head && <small className="sub">{g.head}</small>}<ul>{g.points.map((p, n) => <li key={n}>{p}</li>)}</ul></div>)}
          </div>
        )) : <span className="muted">Small fixes.</span>}
      </details>
    ))}
  </>;
}
