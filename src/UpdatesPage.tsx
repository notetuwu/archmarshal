// Settings → Updates, the trip planner's: the version that runs, whether a newer one is out (Update now, Check now),
// the automatic check, and the update log: every version up to this one on a timeline, newest first, each folding out.
// After an update it opens here once, says from which version, and marks what's new. Installing itself is followed by
// src/updates.ts, so it goes on (and the page reloads into the new version) when Settings is closed meanwhile.
import { useEffect, useState } from "react";
import { ChevronDown, Download, ExternalLink, LoaderCircle, RefreshCw, Sparkles, TriangleAlert } from "lucide-react";
import changelog from "virtual:changelog";
import { compareVersions, type Change, type Release } from "../shared/update";
import { checkNow, installUpdate, seenNews, setAuto, useUpdates } from "./updates";

const RELEASES = "https://github.com/notetuwu/archmarshal/releases";
const time = (ms: number) => new Date(ms).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
const date = (iso: string) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

export function UpdatesPage({ brand }: { brand: string }) {
  const { state: s, follow, checking, error } = useUpdates();
  // (What an update brought is shown while this page is open, and only this once: the server is told at once.)
  const [from] = useState(() => s?.updatedFrom ?? null);
  useEffect(() => { if (from !== null) seenNews(); }, [from]);
  const info = s?.info, st = s?.status, version = s?.version || "";
  const waiting = !!s && s.waitUntil > Date.now(), busy = follow !== "idle";
  const auto = !!info?.newer && info.mode !== "manual";

  const status = !s ? <><span className="state" /> Loading…</>
    : !s.packaged ? <><span className="state down" /> Only the installed app looks for updates (this copy runs from its folder: it's updated with git, the built copy with its Rebuild button).</>
    : checking ? <><span className="state" /> Asking GitHub…</>
    : s.error ? <><span className="state down" /> Couldn't check: {s.error}</>
    : info?.newer ? <><span className="state up" /> <span>{brand} {info.latest} is available</span></>
    : info ? <><span className="state up" /> Up to date</>
    : <><span className="state" /> Not checked yet</>;

  return <>
    <p className="lead">The version that runs, and what changed in each.</p>
    {from !== null && <div className="log-hero"><span className="log-hero-icon"><Sparkles /></span><div><b>Updated to {version}</b>
      <div className="muted small">{from ? `You had ${from}. ` : ""}What's new is marked below.</div></div></div>}
    <div className="box upd-box">
      <div className="upd-row"><div><b>Version</b><div className="muted small">You have {brand} {version}.</div></div>
        <a className="btn small" href={RELEASES} target="_blank" rel="noreferrer">All releases <ExternalLink /></a></div>
      <div className="upd-row"><div><b className="upd-status">{status}</b>
          <div className="muted small">{info?.checkedAt ? `Last checked ${time(info.checkedAt)}.` : ""}{waiting ? ` The next check can be after ${time(s!.waitUntil)}.` : ""}</div></div>
        <div className="upd-acts">
          {info?.newer && (auto
            ? <button type="button" className="btn primary small" disabled={busy} onClick={() => void installUpdate()}>{busy ? <LoaderCircle className="spin" /> : <Download />} {busy ? "Updating…" : "Update now"}</button>
            : <a className="btn primary small" href={info.notesUrl} target="_blank" rel="noreferrer"><Download /> Download</a>)}
          {s?.packaged && <button type="button" className="btn small" disabled={checking || waiting || busy} onClick={() => void checkNow()}><RefreshCw className={checking ? "spin" : ""} /> Check now</button>}
        </div></div>
      {st?.phase === "error" && <div className="msg-error"><TriangleAlert /> The update didn't go through: {st.error}</div>}
      {error && <div className="msg-error"><TriangleAlert /> {error}</div>}
      {s?.packaged && <div className="upd-row"><div><label className="check"><input type="checkbox" checked={s.auto} onChange={(e) => void setAuto(e.target.checked)} /> <b>Check automatically</b></label>
        <div className="muted small">Every hour while the app runs (and when it starts), a bar at the top offers a new version. It backs off when GitHub says to wait.</div></div></div>}
    </div>
    <p className="muted small">Update now downloads the new version (checked against GitHub's checksum), installs it and restarts; your data stays where it is. Where the app can't change itself, it opens the download page instead.</p>
    <UpdateLog version={version} from={from} />
  </>;
}

/** One change: its introduction and its points, under their small headings. */
const Points = ({ c }: { c: Change }) => <>
  {c.intro && <p>{c.intro}</p>}
  {c.groups.map((g, k) => <div key={k}>{g.head && <h5>{g.head}</h5>}<ul>{g.points.map((p, n) => <li key={n}>{p}</li>)}</ul></div>)}
</>;

/** The update log: newest first; those new since the update (else the newest) start unfolded. */
function UpdateLog({ version, from }: { version: string; from: string | null }) {
  const all = changelog as Release[];
  const isNew = (v: string) => from !== null && (from ? compareVersions(v, from) > 0 && compareVersions(v, version) <= 0 : v === version);
  const fresh = all.filter((r) => isNew(r.version));
  const [open, setOpen] = useState<Set<string>>(() => new Set((fresh.length ? fresh : all.slice(0, 1)).map((r) => r.version)));
  const allOpen = all.length > 0 && all.every((r) => open.has(r.version));
  const toggle = (v: string, on: boolean) => setOpen((o) => { const n = new Set(o); if (on) n.add(v); else n.delete(v); return n; });
  return (
    <div className="box log-card">
      <div className="log-bar"><b>Update log</b>{all.length > 0 && <><span className="muted small">{all.length} versions</span>
        <button type="button" className="link-btn" onClick={() => setOpen(allOpen ? new Set() : new Set(all.map((r) => r.version)))}>{allOpen ? "Fold all" : "Unfold all"}</button></>}</div>
      {!all.length ? <p className="muted">This copy was built without its version history. <a className="link-btn" href={RELEASES} target="_blank" rel="noreferrer">See all releases on GitHub <ExternalLink /></a></p>
        : <ol className="log">{all.map((r) => {
          const one = r.changes.length === 1, mark = `${isNew(r.version) ? " new" : ""}${r.version === version ? " current" : ""}`;
          const head = <span className="log-head">
            <span className="log-top"><span className="log-version">{r.version}</span>{isNew(r.version) && <span className="log-badge new">New</span>}{r.version === version && <span className="log-badge">Installed</span>}<span className="log-date">{date(r.date)}</span></span>
            <span className="log-title">{r.changes[0]?.subject || "Small fixes"}{r.changes.length > 1 && <span className="muted"> and {r.changes.length - 1} more</span>}</span>
          </span>;
          // (A single change is already named in the head: with nothing more to it, there's nothing to fold out.)
          const more = !one ? r.changes.length > 0 : !!(r.changes[0].intro || r.changes[0].groups.length);
          return <li key={r.version} className={`log-item${mark}`}>{more
            ? <details open={open.has(r.version)} onToggle={(e) => { const on = (e.currentTarget as HTMLDetailsElement).open; if (on !== open.has(r.version)) toggle(r.version, on); }}>
                <summary>{head}<ChevronDown className="log-chev" /></summary>
                <div className="log-body">{r.changes.map((c, i) => <div key={i}>{!one && <h4>{c.subject}</h4>}<Points c={c} /></div>)}</div>
              </details>
            : <div className="log-plain">{head}</div>}</li>;
        })}</ol>}
    </div>
  );
}
