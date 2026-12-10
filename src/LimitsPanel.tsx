// Settings → Usage and limits: how much of each connected AI is left. The Claude plan's limits as Claude
// Code reports them (bars, and when each starts afresh), a Gemini key's exact limits per model, an OpenRouter key's
// credit. Models on this computer have none.
import { Fragment, useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, put } from "./api";

interface UsageLimit { name: string; percent: number; resetsAt?: number; near?: boolean }
type Limit = number | null;
interface Limits {
  claude: { usage: { plan: string; limits: UsageLimit[]; extra?: { used: number; cap: number; currency: string; reached: boolean } } | null } | null;
  gemini: { limits: { project: string; billing: boolean | null; models: { model: string; perDay?: Limit; perMinute?: Limit; used: number }[]; resetsAt: number } | null; note: string; project: string } | null;
  openrouter: { used: number; cap: number | null; left: number | null; freeTier: boolean } | { note: string } | null;
  unknown: ("anthropic" | "openai")[];
}

/** "in 3 h", "in 2 days": when a limit starts afresh. */
function until(at?: number) {
  if (!at) return "";
  const mins = Math.round((at - Date.now()) / 60000);
  if (mins <= 0) return "starts afresh now";
  if (mins < 90) return `starts afresh in ${mins} min`;
  if (mins < 36 * 60) return `starts afresh in ${Math.round(mins / 60)} h`;
  return `starts afresh in ${Math.round(mins / 1440)} days`;
}
const amount = (n: Limit | undefined) => (n === undefined ? "" : n === null ? "none" : n === -1 ? "no limit" : n.toLocaleString());
/** A bar's colour: calm until it matters (from 80% used, or when the service calls it close), red only when it's used up. */
const tone = (percent: number, near = false) => (percent >= 100 ? "out" : percent >= 80 || near ? "near" : "");
const money = (n: number, currency = "USD") => n.toLocaleString(undefined, { style: "currency", currency, maximumFractionDigits: 2 });

export function LimitsPanel({ brand }: { brand: string }) {
  const [l, setL] = useState<Limits | null>(null);
  const [loading, setLoading] = useState(false);
  const [project, setProject] = useState<string | null>(null);
  const load = useCallback((fresh = false) => { setLoading(true); return api<Limits>(`/api/limits${fresh ? "?fresh=1" : ""}`).then(setL).catch(() => {}).finally(() => setLoading(false)); }, []);
  useEffect(() => { load(); }, [load]);
  if (!l) return <p className="muted">{loading ? "Asking each service…" : "Couldn't be read."}</p>;
  const c = l.claude, g = l.gemini, o = l.openrouter;
  const nothing = !c && !g && !o && !l.unknown.length;

  return <>
    <div className="rows">
      {c && (
        <div className="lim">
          <div className="lim-head"><b>Claude Code</b>{c.usage ? <span className="chip">{c.usage.plan ? `${c.usage.plan[0].toUpperCase()}${c.usage.plan.slice(1)} plan` : "your plan"}</span> : <span className="state down">limits not readable</span>}</div>
          {c.usage ? <>
            {c.usage.limits.map((x) => (
              <div className="lim-bar" key={x.name}>
                <span>{x.name[0].toUpperCase() + x.name.slice(1)}</span>
                <i><em className={tone(x.percent, x.near)} style={{ width: `${Math.min(100, Math.max(0, x.percent))}%` }} /></i>
                <small>{Math.round(x.percent)}% used{x.resetsAt ? ` · ${until(x.resetsAt)}` : ""}</small>
              </div>
            ))}
            {c.usage.extra && <small className="muted">Extra usage beyond the plan: {money(c.usage.extra.used, c.usage.extra.currency)} of {money(c.usage.extra.cap, c.usage.extra.currency)} this month{c.usage.extra.reached ? " (reached)" : ""}.</small>}
          </> : <small className="muted">Claude Code is on this computer, but it didn't give any plan limits: it may not be signed in (run <code>claude</code> in a terminal once), or it's signed in with an API key, which has no plan.</small>}
        </div>
      )}
      {g && (
        <div className="lim">
          <div className="lim-head"><b>Google Gemini</b>{g.limits && <span className="chip">{g.limits.billing === true ? "billing on: paid limits" : g.limits.billing === false ? "free tier" : "tier unknown"}</span>}
            <span className="fill" /><span className="muted" style={{ fontSize: ".86em" }}>project</span>
            <input className="lim-project" value={project ?? g.project} onChange={(e) => setProject(e.target.value)} placeholder="its ID or number" spellCheck={false}
              onBlur={async () => { if (project !== null && project.trim() !== g.project) { await put("/api/settings", { ai: { geminiProject: project.trim() } }).catch(() => {}); setProject(null); load(true); } }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} title="The Google Cloud project your Gemini key is in (AI Studio shows it next to the key). Empty: the project of your Google sign-in ID." /></div>
          {g.note && <small className={g.limits ? "muted" : "warn"}>{g.note}</small>}
          {g.limits && (g.limits.models.length ? <>
            {g.limits.models.map((m) => {
              const day = typeof m.perDay === "number" && m.perDay > 0 ? m.perDay : 0, percent = day ? (m.used / day) * 100 : 0;
              return (
                <div className="lim-bar" key={m.model}>
                  <span title={m.model}>{m.model}</span>
                  <i>{day > 0 && <em className={tone(percent)} style={{ width: `${Math.min(100, percent)}%` }} />}</i>
                  <small>{day ? `${m.used.toLocaleString()} of ${day.toLocaleString()} today` : m.perDay === -1 ? "no daily limit" : `${m.used.toLocaleString()} today`}{typeof m.perMinute === "number" && m.perMinute > 0 ? ` · ${m.perMinute.toLocaleString()} a minute` : ""}</small>
                </div>
              );
            })}
            <small className="muted">The models this key can use on this tier, with the requests each may have. Google doesn't say how many were made, so “today” counts what {brand} itself sent; the day {until(g.limits.resetsAt)} (midnight Pacific time).</small>
          </> : <small className="muted">Google listed no limits for the models this key can use.</small>)}
        </div>
      )}
      {o && (
        <div className="lim">
          <div className="lim-head"><b>OpenRouter</b>{"freeTier" in o && o.freeTier && <span className="chip">free tier</span>}</div>
          {"note" in o ? <small className="warn">{o.note}</small>
            : o.cap ? <div className="lim-bar"><span>Credit</span><i><em className={tone((o.used / o.cap) * 100)} style={{ width: `${Math.min(100, (o.used / o.cap) * 100)}%` }} /></i><small>{money(o.used)} of {money(o.cap)} used{o.left !== null ? ` · ${money(o.left)} left` : ""}</small></div>
            : <small className="muted">{money(o.used)} used so far; the key has no spending cap.</small>}
        </div>
      )}
      {l.unknown.map((id) => (
        <div className="lim" key={id}>
          <div className="lim-head"><b>{id === "anthropic" ? "Anthropic" : "OpenAI"}</b></div>
          <small className="muted">An API key doesn't let its limits or balance be read: see <a href={id === "anthropic" ? "https://console.anthropic.com/settings/limits" : "https://platform.openai.com/settings/organization/limits"} target="_blank" rel="noreferrer">its own page</a>.</small>
        </div>
      ))}
      {nothing && <div className="lim"><small className="muted">Nothing connected has limits. Models on this computer are never limited; Claude Code and API keys show here once they're set up.</small></div>}
    </div>
    <div className="row">
      <button className="link-btn" disabled={loading} onClick={() => load(true)}><RefreshCw className={loading ? "spin" : ""} /> {loading ? "Asking…" : "Look again"}</button>
      <span className="muted" style={{ fontSize: ".86em" }}>Models on this computer have no limits. {brand} reads these from each service; nothing is counted here.</span>
    </div>
  </>;
}
