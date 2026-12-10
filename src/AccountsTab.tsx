// Settings → Accounts: Google, for Gmail in the chat and in the apps opened inside, and Google Drive for the apps
// granted it. The person's own sign-in ID (a free "client" from the Google Cloud Console; GoogleGuide.tsx walks through
// making it and signing in), the accounts connected with it, and whether models over the internet may read mail.
import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Mail, Plus, Trash2, TriangleAlert } from "lucide-react";
import type { AppInfo, GoogleStatus } from "../shared/types";
import { api, post, put } from "./api";
import { GoogleGuide } from "./GoogleGuide";

export function AccountsTab({ brand, apps }: { brand: string; apps: AppInfo[] }) {
  const [g, setG] = useState<GoogleStatus | null>(null);
  const [note, setNote] = useState("");
  /** A new client typed into the fields on the tab. */
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  /** The guide window: the step it opens at ("" where it was left, "signin", "client"); null when closed. */
  const [guide, setGuide] = useState<string | null>(null);
  const load = useCallback(() => api<GoogleStatus>("/api/google").then(setG).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  if (!g) return null;

  const tripRunning = apps.some((a) => a.id === "trip" && a.running);
  /** The apps that would use Google Drive and were granted it. */
  const driveApps = apps.filter((a) => a.enabled && (a.wants || []).includes("drive") && a.grants.drive).map((a) => a.name);
  const wantsDrive = apps.some((a) => (a.wants || []).includes("drive"));
  /** The same for reading the account's Google Cloud projects (a Gemini key's exact limits). */
  const cloudApps = apps.filter((a) => a.enabled && (a.wants || []).includes("cloud") && a.grants.cloud).map((a) => a.name);
  const wantsCloud = cloudApps.length > 0;
  /** What the apps were granted that no connected account has. */
  const missing = [
    ...(driveApps.length && !g.driveEmail ? [{ what: "Google Drive", apps: driveApps }] : []),
    ...(cloudApps.length && !g.cloudEmail ? [{ what: "your Google Cloud projects (for a Gemini key's exact limits)", apps: cloudApps }] : []),
  ];
  const run = async (work: () => Promise<GoogleStatus | void>, done = "") => {
    setNote("");
    try { const s = await work(); if (s) setG(s); else await load(); setNote(done); } catch (e) { setNote((e as Error).message); }
  };

  const saveClient = () => run(async () => { const s = await put<GoogleStatus>("/api/google/client", { id, secret }); setId(""); setSecret(""); return s; }, "Saved.");
  /** Copies the saved client's ID or secret (asked of the server only now: the page doesn't keep the secret). */
  const copy = (what: "id" | "secret") => run(async () => {
    const c = await api<{ id: string; secret: string }>("/api/google/client");
    await navigator.clipboard.writeText(c[what]);
  }, what === "id" ? "Client ID copied." : "Client secret copied.");

  return <>
    <h2>Google accounts</h2>
    <div className="box">
      {missing.length > 0 && g.accounts.length > 0 && (
        <div className="wz-warn" role="note"><TriangleAlert />
          <span><b>One more sign-in is needed.</b> You let {missing.map((m) => m.apps).flat().filter((x, n, all) => all.indexOf(x) === n).join(" and ")} use {missing.map((m) => m.what).join(" and ")}, but no account here is connected with {missing.length > 1 ? "those" : "that"}. Sign in again with the account it should be, and on Google's page tick every box (“Select all”): Google leaves them unticked.
            <span className="row" style={{ marginTop: 8 }}><button className="btn primary small" onClick={() => setGuide("signin")}><KeyRound /> Sign in again</button></span></span>
        </div>
      )}
      <div className="rows">
        {g.accounts.map((a) => (
          <div className="src" key={a.email}>
            <b><Mail style={{ verticalAlign: "-0.15em" }} /> {a.email}</b>
            <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
              <span className={`state ${a.expired || a.readOnly ? "down" : "up"}`}>{a.expired ? "signed out by Google" : a.readOnly ? "reading only" : "connected"}</span>
              {(a.expired || a.readOnly || (wantsDrive && !a.drive)) && <button className="btn small" disabled={!g.clientId} onClick={() => setGuide("signin")}>Sign in again</button>}
              <button className="icon-btn" title={`Forget ${a.email} here. (To withdraw the permission altogether, remove it in your Google account under Security → third-party access; that also signs the trip planner out if it uses the same sign-in ID.)`} onClick={() => run(() => post<GoogleStatus>("/api/google/gmail/signout", { email: a.email }))}><Trash2 /></button>
            </span>
            <small>{a.expired ? "Sign in again to use it." : a.readOnly ? "Connected before Mail could send. Sign in again and pick it to reply and organise." : "reading, organising and sending what you write"}
              {a.drive ? (g.driveEmail === a.email ? " · its Google Drive is used by the apps you grant Drive" : <> · has Google Drive <button className="link-btn" onClick={() => run(() => put<GoogleStatus>("/api/google/drive-account", { email: a.email }))}>use this one for apps</button></>) : !a.readOnly && !a.expired ? " · connected without Google Drive" : ""}
              {a.cloud ? (g.cloudEmail === a.email ? " · its Google Cloud projects can be read by the apps you grant that" : " · has Google Cloud access") : ""}</small>
            {!a.readOnly && !a.expired && (
              <details className="fold" style={{ gridColumn: "1 / -1" }}><summary>Signature{g.signatures[a.email] ? "" : " (none)"}</summary>
                <textarea rows={3} defaultValue={g.signatures[a.email] || ""} placeholder={"What goes under every new email from this account, e.g.\nKind regards\nYour name"}
                  onBlur={(e) => { const text = e.target.value.trim(); if (text !== (g.signatures[a.email] || "")) run(async () => { await put("/api/settings", { mail: { signatures: { [a.email]: text } } }); }, "Signature saved."); }} /></details>
            )}
          </div>
        ))}
        {!g.accounts.length && <div className="src"><span className="muted">No account connected yet.</span></div>}
      </div>
      <div className="row">
        <button className="btn primary small" onClick={() => setGuide(g.clientId ? "signin" : "")}><Plus /> {g.signingIn ? "Waiting for Google…" : "Connect a Google account"}</button>
        {!g.clientId && <span className="muted" style={{ fontSize: ".9em" }}>The guide sets up the sign-in ID first.</span>}
        {g.signInError && <span className="warn" style={{ fontSize: ".9em" }}><TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {g.signInError}</span>}
      </div>
      <label className="check"><input type="checkbox" checked={g.mailToCloud} onChange={(e) => run(async () => { await put("/api/settings", { mail: { cloud: e.target.checked } }); })} />
        <span>Let models over the internet read mail too <span className="muted">(off: only models running on this computer get the mail tools and help in Mail)</span></span></label>
      <details className="fold"><summary>What a connected account is used for</summary>
        <span className="muted">It shows under <b>Mail</b>, where you read, organise and answer it, and the chat can find and read emails and draft new ones. An email is only ever sent when you press Send yourself, and nothing is deleted for good (the bin is Gmail's). Apps opened in here that you grant Gmail, like the trip planner, can only read.</span></details>
    </div>

    <h2>Sign-in ID</h2>
    <div className="box">
      <div className="box-head"><b>Your Google sign-in ID</b><span className={`state ${g.clientId ? "up" : ""}`}>{g.clientId ? "saved" : "not set up"}</span><span className="fill" />
        {g.clientId && <button className="link-btn" onClick={() => { if (confirm("Remove the sign-in ID? The connected accounts are forgotten too.")) run(() => api<GoogleStatus>("/api/google/client", { method: "DELETE" })); }}>Remove</button>}</div>
      {g.clientId ? <span className="muted small">Your own free "client" in your Google project: the accounts above sign in through it.</span> : <p className="lead">{brand} ships with no Google sign-in of its own: you bring yours, a free "client" in your own Google project, so nobody shares anybody's limits and nothing goes through anyone else's server. It takes about five to ten minutes, once, and the guide goes through it step by step.</p>}
      <div className="row">
        <button className={`btn small${g.clientId ? "" : " primary"}`} onClick={() => setGuide("")}><KeyRound /> {g.clientId ? "Open the guide again" : "Set up Google, step by step"}</button>
        {tripRunning && !g.clientId && <>
          <button className="btn small" onClick={() => run(() => put<GoogleStatus>("/api/google/client", { fromPlanner: true }), "Taken from the trip planner. Open the guide to switch on the Gmail API in that project and sign in.")}>Use the trip planner's</button>
          <span className="muted" style={{ fontSize: ".9em" }}>If you set Google up in the trip planner already, the same ID works here.</span>
        </>}
      </div>
      {g.clientId && (
        <details className="fold"><summary>The client's ID and secret</summary>
        <div className="rows">
          <div className="src"><b>Client ID</b><button className="btn small" onClick={() => copy("id")}><Copy /> Copy</button><small><code>{g.clientId}</code></small></div>
          <div className="src"><b>Client secret</b><button className="btn small" onClick={() => copy("secret")}><Copy /> Copy</button><small>Saved on this computer; not shown here.</small></div>
        </div>
        </details>
      )}
      <details className="fold" open={!g.clientId}>
        <summary>{g.clientId ? "Use a different client" : "Enter a client you already have"}</summary>
        <div className="grid2">
          <label className="field">Client ID<input value={id} onChange={(e) => setId(e.target.value)} placeholder="…apps.googleusercontent.com (or paste the downloaded JSON)" autoComplete="off" spellCheck={false} /></label>
          <label className="field">Client secret<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={g.clientId ? "Paste the new one" : "GOCSPX-…"} autoComplete="off" /></label>
        </div>
        <div className="row" style={{ marginTop: 10 }}><button className="btn small" disabled={!id.trim()} onClick={saveClient}>Save the client</button>
          {g.clientId && <span className="muted" style={{ fontSize: ".88em" }}>A different client forgets the connected accounts: they have to sign in again.</span>}</div>
      </details>
    </div>
    {note && <p className="muted" style={{ marginTop: 12 }}>{note}</p>}
    {guide !== null && <GoogleGuide brand={brand} status={g} wantsDrive={wantsDrive} wantsCloud={wantsCloud} at={guide} onStatus={setG} onClose={() => { setGuide(null); load(); }} />}
  </>;
}
