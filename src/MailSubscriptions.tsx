// Mail → Subscriptions: the newsletters and mailing lists in the connected accounts (any sender whose mail has an
// unsubscribe header), the busiest first, to leave a few or all of them at once. Senders that take one click or an
// email are left from here; one that only has a web page gets a button that opens it. The work is subscriptions.ts.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, CheckCircle2, ExternalLink, MailMinus, MailX, RefreshCw, Search, TriangleAlert, X } from "lucide-react";
import { api, post, streamLines } from "./api";
import { Avatar } from "./Avatar";

interface Sub { account: string; address: string; name: string; count: number; date: string; subject: string; unread: number; how: "oneclick" | "mailto" | "web"; web?: string; done?: { at: string; how: string; since: number } }
interface Outcome { account: string; address: string; ok: boolean; how?: string; text: string; web?: string }

const key = (s: { account: string; address: string }) => `${s.account}|${s.address}`;
const HOW: Record<Sub["how"], [string, string]> = {
  oneclick: ["One click", "The sender takes you off its list straight away"],
  mailto: ["By email", "An unsubscribe email is sent from your account to the address the sender gives for it"],
  web: ["Web page", "This sender only offers a web page: open it to finish there"],
};
function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

interface Props { account: string; several: boolean; canWrite: (email: string) => boolean; onSearch: (q: string, account: string) => void }

export function MailSubscriptions({ account, several, canWrite, onSearch }: Props) {
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [hideDone, setHideDone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [archive, setArchive] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Record<string, Outcome>>({});

  const load = useCallback(async (fresh = false) => {
    setLoading(true); setError("");
    try { setSubs(await api<Sub[]>(`/api/mail/subscriptions?${new URLSearchParams({ account, ...(fresh ? { fresh: "1" } : {}) })}`)); }
    catch (e) { setError((e as Error).message); }
    setLoading(false);
  }, [account]);
  useEffect(() => { setPicked(new Set()); setResults({}); load(); }, [load]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (subs || []).filter((s) => (!hideDone || !s.done || s.done.since || results[key(s)]) && (!f || `${s.name} ${s.address} ${s.subject}`.toLowerCase().includes(f)));
  }, [subs, filter, hideDone, results]);
  // What can be left from here: not done already, and not only by a web page (or by email from a read-only account).
  const leavable = (s: Sub) => s.how !== "web" && (!s.done || !!s.done.since) && !results[key(s)]?.ok && (s.how === "oneclick" || canWrite(s.account));
  const pickable = shown.filter(leavable);
  const chosen = (subs || []).filter((s) => picked.has(key(s)) && leavable(s));
  const all = pickable.length > 0 && pickable.every((s) => picked.has(key(s)));
  const doneCount = (subs || []).filter((s) => s.done && !s.done.since).length;
  const toggle = (s: Sub) => setPicked((was) => { const next = new Set(was); if (next.has(key(s))) next.delete(key(s)); else next.add(key(s)); return next; });

  async function go() {
    setAsking(false); setBusy(true);
    const ctrl = new AbortController();
    try {
      await streamLines<{ type: string } & Partial<Outcome> & { error?: string }>("/api/mail/unsubscribe", { picks: chosen.map(({ account, address }) => ({ account, address })), archive }, (ev) => {
        if (ev.type === "result" && ev.address) {
          const r = ev as Outcome;
          setResults((was) => ({ ...was, [key(r)]: r }));
          if (r.ok) setPicked((was) => { const next = new Set(was); next.delete(key(r)); return next; });
        }
        if (ev.type === "error") setError(ev.error || "That didn't work.");
      }, ctrl.signal);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  function openPage(s: Sub, link: string) {
    window.open(link, "_blank", "noopener,noreferrer");
    post("/api/mail/unsubscribe/opened", { account: s.account, address: s.address }).catch(() => {});
    setResults((was) => ({ ...was, [key(s)]: { account: s.account, address: s.address, ok: true, how: "web", text: "Page opened: finish there." } }));
  }

  const sums = Object.values(results), okN = sums.filter((r) => r.ok && r.how !== "web").length, badN = sums.filter((r) => !r.ok).length;

  return (
    <div className="mail-subs">
      <div className="mail-list-head">
        <b>Subscriptions</b>
        {subs && <span>{subs.length} sender{subs.length === 1 ? "" : "s"} in the last 6 months{doneCount ? ` · ${doneCount} left` : ""}</span>}
        <span className="fill" />
        <label className="subs-filter"><Search /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" spellCheck={false} />{filter && <button className="icon-btn" title="Clear" onClick={() => setFilter("")}><X /></button>}</label>
        <button className="icon-btn" title="Look through the mail again" disabled={loading || busy} onClick={() => load(true)}><RefreshCw className={loading ? "spin" : ""} /></button>
      </div>

      <div className="subs-bar">
        <label className="check" title="Every sender shown that can be left from here"><input type="checkbox" checked={all} disabled={!pickable.length || busy} onChange={() => setPicked(all ? new Set() : new Set([...picked, ...pickable.map(key)]))} /> Select all</label>
        <span className="muted">{chosen.length ? `${chosen.length} selected` : ""}</span>
        <span className="fill" />
        {doneCount > 0 && <button type="button" className={`subs-opt${hideDone ? " on" : ""}`} role="switch" aria-checked={hideDone} onClick={() => setHideDone((h) => !h)}>Hide the ones I left<i /></button>}
        <button type="button" className={`subs-opt${archive ? " on" : ""}`} role="switch" aria-checked={archive} disabled={busy} title="Also take their emails out of the inbox (they stay under All mail)" onClick={() => setArchive((a) => !a)}><Archive /> Archive their emails too<i /></button>
        {asking
          ? <span className="subs-ask">Unsubscribe from {chosen.length}?{chosen.some((s) => s.how === "mailto") ? " Some get an email from your account." : ""}<button className="btn small primary" onClick={go}>Yes</button><button className="btn small" onClick={() => setAsking(false)}>Cancel</button></span>
          : <button className="btn primary small" disabled={!chosen.length || busy} onClick={() => setAsking(true)}><MailMinus /> {busy ? "Unsubscribing…" : `Unsubscribe${chosen.length ? ` from ${chosen.length}` : ""}`}</button>}
      </div>
      {(okN > 0 || badN > 0) && <div className="subs-sum">{okN > 0 && <span className="ok"><CheckCircle2 /> {okN} unsubscribed</span>}{badN > 0 && <span className="warn"><TriangleAlert /> {badN} couldn't be done here (see below)</span>}{busy && <span className="dots" />}</div>}

      <div className="mail-items subs-items">
        {error && <p className="warn mail-note"><TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {error}</p>}
        {!subs && loading && <div className="empty">Looking through the last 6 months of mail for newsletters and lists…<br /><small className="muted">This takes a little while the first time.</small></div>}
        {subs && !shown.length && !loading && <div className="empty">{filter ? "None match." : subs.length ? "You've left all of them." : "No subscriptions found."}</div>}
        {shown.map((s) => {
          const r = results[key(s)], can = leavable(s), link = r?.web || s.web;
          return (
            <div key={key(s)} className={`subs-row${picked.has(key(s)) && can ? " on" : ""}${(s.done && !s.done.since) || r?.ok ? " left" : ""}`} onClick={() => can && !busy && toggle(s)}>
              <input type="checkbox" checked={picked.has(key(s)) && can} disabled={!can || busy} onChange={() => toggle(s)} onClick={(e) => e.stopPropagation()} aria-label={`Select ${s.name}`} />
              <Avatar name={s.name} />
              <span className="who"><b>{s.name}</b><span className="muted">{s.address}</span>{several && <small className="muted">{s.account}</small>}</span>
              <span className="subj">{s.subject}</span>
              <span className="n" title={`${s.count} email${s.count === 1 ? "" : "s"} in the last 6 months${s.unread ? `, ${s.unread} unread` : ""}; the newest on ${when(s.date)}`}><b>{s.count}</b> · {when(s.date)}{s.unread ? <i> · {s.unread} unread</i> : null}</span>
              <span className="state" onClick={(e) => e.stopPropagation()}>
                {r ? <span className={r.ok ? "ok" : "warn"} title={r.text}>{r.ok ? <CheckCircle2 /> : <TriangleAlert />} {r.text}</span>
                  : s.done ? (s.done.since ? <span className="warn" title={`Left on ${when(s.done.at)}, and they've written since`}><MailX /> Still sending</span> : <span className="ok"><CheckCircle2 /> Left {when(s.done.at)}</span>)
                  : <span className="chip" title={HOW[s.how][1]}>{HOW[s.how][0]}</span>}
                {link && (s.how === "web" || (r && !r.ok)) && <button className="btn small" onClick={() => openPage(s, link)}><ExternalLink /> Open page</button>}
                {s.how === "mailto" && !canWrite(s.account) && !r && <span className="muted" title="Connect the account again in Settings → Accounts to send mail">read-only</span>}
                <button className="icon-btn" title="See their emails" onClick={() => onSearch(`from:${s.address}`, s.account)}><Search /></button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
