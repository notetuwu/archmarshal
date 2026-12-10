// Connecting Google, one step per screen, in a window over Settings → Accounts: each person uses their own free app
// ("client") at Google, so the steps make it, paste its ID and secret here, and sign in. It first asks how much help
// is wanted: guided, for a first time (one thing per screen: what the page is, why it's needed, what to press), or a
// short checklist for people who know the Google Cloud Console. With a client already saved, only what's still needed
// is shown (the APIs, signing in). The way chosen and the step it was on are remembered. This is the trip planner's
// guide (its web/src/settings/connect-wizard.ts and google-steps.ts), moved here.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, TriangleAlert, X } from "lucide-react";
import type { GoogleStatus } from "../shared/types";
import { api, post, put } from "./api";

type Mode = "guided" | "quick";
interface Part {
  id: string; title: string;
  /** Left out when a client is saved already. */
  setupOnly?: boolean;
  /** Guided: what the page is, why this is needed, and what to do there. */
  what: ReactNode; why: ReactNode; how: ReactNode[];
  /** What can't be undone, shown in a box at the top of the screen. */
  warn?: ReactNode;
  /** Quick: the whole step in a line or two. */
  short: ReactNode;
  links: ReactNode;
  /** Values to copy or fields to fill, below the instructions. */
  fields?: ReactNode;
}

const Link = ({ href, children }: { href: string; children: string }) => <a className="btn small" href={href} target="_blank" rel="noreferrer">{children} <ExternalLink /></a>;
const ApiPage = ({ id, name }: { id: string; name: string }) => <Link href={`https://console.cloud.google.com/apis/library/${id}`}>{name}</Link>;
function Copyable({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <span className="wz-copy"><code>{text}</code><button type="button" className="icon-btn" title="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>{done ? <Check /> : <Copy />}</button></span>;
}
/** A box of Google's form, under the name Google gives it: what to paste there, or why it stays empty. */
const Box = ({ name, value, note }: { name: ReactNode; value?: string; note?: string }) => <div className="wz-box"><span>{name}</span>{value ? <Copyable text={value} /> : <i>{note}</i>}</div>;

const HOME = "https://github.com/notetuwu/trip-planner", PRIVACY = "https://github.com/notetuwu/trip-planner/blob/main/PRIVACY.md";

const STEP_KEY = "archmarshal-google-step", MODE_KEY = "archmarshal-google-mode";
const kept = (key: string) => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
const keep = (key: string, value: string) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* private window */ } };

interface Props {
  brand: string; status: GoogleStatus;
  /** An app in the list would use Google Drive: connecting asks for it unless unticked. */
  wantsDrive: boolean;
  /** An app in the list would read the account's Google Cloud projects (a Gemini key's exact limits). */
  wantsCloud: boolean;
  /** The step to open at ("signin" to connect an account, "client" to change the client); "" starts where it was left. */
  at: string;
  onStatus: (s: GoogleStatus) => void; onClose: () => void;
}

export function GoogleGuide({ brand, status: s, wantsDrive, wantsCloud, at, onStatus, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [mode, setMode] = useState<Mode | "">(() => (s.clientId || at ? (kept(MODE_KEY) === "quick" ? "quick" : "guided") : ""));
  /** Every setup step, although a client is saved (to change it, or to look something up). */
  const [all, setAll] = useState(at === "client");
  const [current, setCurrent] = useState(at || kept(STEP_KEY));
  const [drive, setDrive] = useState(wantsDrive);
  const [cloud, setCloud] = useState(wantsCloud);
  const apis = 1 + (drive ? 1 : 0) + (cloud ? 2 : 0);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [note, setNote] = useState("");
  /** The accounts there were when this opened: one more, or one that now has Drive, is what signing in was for. */
  const before = useRef(JSON.stringify(s.accounts));

  // While Google's page is open in the other tab: look until it's done.
  useEffect(() => {
    if (!s.signingIn) return;
    const timer = setInterval(() => api<GoogleStatus>("/api/google").then(onStatus).catch(() => {}), 1500);
    return () => clearInterval(timer);
  }, [s.signingIn, onStatus]);

  const setup = all || !s.clientId;
  const clientFields = <>
    <label className="field">Client ID<input value={id} onChange={(e) => setId(e.target.value)} placeholder="…apps.googleusercontent.com (or paste the downloaded JSON)" autoComplete="off" spellCheck={false} /></label>
    <label className="field">Client secret<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="GOCSPX-…" autoComplete="off" spellCheck={false} /></label>
    {s.clientId && <span className="muted wz-small">A client is saved already; leave these empty to keep it. A different one forgets the connected accounts.</span>}
  </>;
  const parts: Part[] = [
    {
      id: "project", title: "Pick a project", setupOnly: true,
      what: <>The <b>Google Cloud Console</b> is Google's settings site for people who connect apps to Google. It's busy and looks technical, but you only need a few pages of it. A <b>project</b> is a folder there that holds one app's settings.</>,
      why: "Everything in the next steps is saved inside a project, so you need one first. It's free and needs no payment details.",
      how: [
        "Open the console and sign in with your Google account. On a first visit, agree to the terms. You can ignore offers of a free trial.",
        <>Press the project picker at the top left, then <i>New project</i>. Any name works, e.g. “{brand}”. Press <i>Create</i>. If you have a Gemini key, pick its project instead (usually “Default Gemini Project”); a project you made for the trip planner works too.</>,
        <>A new project isn't selected by itself: Google takes you back while it's still being made, with the progress in a notification at the top right. When it's done, press <i>Select project</i> in that notification (the bell icon opens it again), or choose it in the project picker.</>,
        "Check that the picker now shows that project. Look again on each page you open later.",
      ],
      short: "Pick or create any project (the Gemini key's or the trip planner's if you have one). A new one isn't selected by itself: select it once it's made.",
      links: <Link href="https://console.cloud.google.com/">Google Cloud Console</Link>,
    },
    {
      id: "apis", title: apis > 1 ? `Switch on ${["", "", "two", "three", "four"][apis]} APIs` : "Switch on the Gmail API",
      what: <>An <b>API</b> is the way one program talks to a Google service. {apis > 1 ? "Each link opens one service's page" : "The link opens the Gmail service's page"} in the console, with a big button on it.</>,
      why: <>{apis > 1 ? "They're" : "It's"} off in a project until you switch {apis > 1 ? "them" : "it"} on. Without Gmail's, {brand} can't show your mail even after you sign in{drive ? "; without Drive's, the apps you grant Google Drive (the trip planner syncs trips there) can't open anything" : ""}{cloud ? "; Service Usage and Cloud Billing are what a Gemini key's exact limits are read from, and those two must be on in the project the Gemini key is in" : ""}. It costs nothing.</>,
      how: [<>Open {apis > 1 ? "each page" : "the page"} and press <b>Enable</b>. If the button says <i>Manage</i>, it's on already.</>],
      short: <><b>Enable</b> {apis > 1 ? "each" : "it"}.</>,
      links: <><ApiPage id="gmail.googleapis.com" name="Gmail API" />{drive && <ApiPage id="drive.googleapis.com" name="Google Drive API" />}{cloud && <><ApiPage id="serviceusage.googleapis.com" name="Service Usage API" /><ApiPage id="cloudbilling.googleapis.com" name="Cloud Billing API" /></>}</>,
    },
    {
      id: "brand", title: "Name the app", setupOnly: true,
      what: <><b>Branding</b> is what Google shows on the sign-in page: the app's name and who to contact. Here the “app” is your own private connection between {brand} and your Google account.</>,
      why: "Google doesn't let anyone sign in to an app that has no name. Only you (and anyone you give it to) will see this.",
      how: [
        <>Press <i>Get started</i> (not shown if the project already has a sign-in screen).</>,
        <><b>App name:</b> type “{brand}”.</>,
        <><b>User support email:</b> choose your own email from the list. Press <i>Next</i>.</>,
        <><b>Audience:</b> pick <b>External</b> (“Internal” is only for company accounts). Press <i>Next</i>.</>,
        <><b>Contact information:</b> type your email again. Press <i>Next</i>.</>,
        <><b>Finish:</b> tick the box to agree to Google's policy, press <i>Continue</i>, then <i>Create</i>.</>,
      ],
      short: <><i>Get started</i>: name “{brand}”, audience <b>External</b>, your email.</>,
      links: <Link href="https://console.cloud.google.com/auth/branding">Branding</Link>,
    },
    {
      id: "domain", title: "Fill in the app domain", setupOnly: true,
      what: <>Further down the same <i>Branding</i> page are boxes for web addresses that tell people about an app: <b>App domain</b> and <b>Authorized domains</b>.</>,
      why: <>Google won't let you publish the app (the next step) while these are empty. You don't need a website of your own: any public page does, and the trip planner's below work. <i>Authorized domains</i> says which site those links are on.</>,
      how: [
        <>Open <i>Branding</i> and scroll down to the heading <i>App domain</i>.</>,
        <>Fill in the <b>home page</b> and <b>privacy policy</b> links: press the copy button here, click into the box with the same name on Google's page and paste (Ctrl+V, on a Mac ⌘V). The <b>terms of service</b> link doesn't need to be filled in.</>,
        <>Under <i>Authorized domains</i>, press <b>+ Add domain</b> first: that makes the box appear. Paste <code>github.com</code> into it. If it's listed already, leave it as it is.</>,
        <>Scroll to the bottom of Google's page and press <b>Save</b>.</>,
      ],
      short: <>Further down <i>Branding</i>: home page and privacy policy links (terms of service stays empty), <b>+ Add domain</b> for <code>github.com</code>, then <b>Save</b>.</>,
      links: <Link href="https://console.cloud.google.com/auth/branding">Branding</Link>,
      fields: <>
        <div className="wz-form">
          <h4>App domain</h4>
          <Box name="Application home page" value={HOME} />
          <Box name="Application privacy policy link" value={PRIVACY} />
          <Box name="Application terms of service link" note="Leave empty" />
          <h4>Authorized domains</h4>
          <Box name={<>Press <b>+ Add domain</b>, then paste into the new box</>} value="github.com" />
        </div>
        <details className="fold"><summary>Something not working?</summary><ul className="wz-help">
          <li><b>You can't find App domain:</b> it's on the <i>Branding</i> page, below the app name and logo. Scroll down. If you only see <i>Get started</i>, do the step before this one first.</li>
          <li><b>Red text under Authorized domains:</b> the box takes only <code>github.com</code>, with no <code>https://</code> and nothing after it. If <code>github.com</code> is listed twice, remove one.</li>
          <li><b>Red text under a link:</b> clear the box and paste again with the copy button, so nothing is missing and there are no spaces.</li>
          <li><b>Save does nothing:</b> look further up and down the page for a box marked red, such as an empty <i>Developer contact information</i> (your email).</li>
          <li><b>Asked to verify the branding:</b> remove the logo if you added one, and don't send anything in.</li>
        </ul></details>
      </>,
    },
    {
      id: "publish", title: "Publish it", setupOnly: true,
      what: <>The <b>Audience</b> page says who may sign in. A new app is in <i>Testing</i>.</>,
      why: "In Testing, Google signs you out every 7 days. Publishing stops that. It doesn't list your app anywhere or share anything: nobody can use it without the ID and secret you get shortly.",
      how: [
        <>Press <b>Publish app</b> and confirm, so it says <i>In production</i>.</>,
        "If Google mentions verification, don't send the app in: that's for apps offered to the public.",
      ],
      short: <><b>Publish app</b> (<i>In production</i>), or you're signed out every 7 days. No verification needed.</>,
      links: <Link href="https://console.cloud.google.com/auth/audience">Audience</Link>,
    },
    {
      id: "client", title: "Create the client", setupOnly: true,
      what: <>A <b>client</b> is a pair of codes, an ID and a secret, that tells Google which app is asking to sign you in.</>,
      why: `This is what links ${brand} on this computer to the app you just set up. The secret stays on this computer.`,
      warn: <><b>Don't close Google's dialog yet.</b> After you press <i>Create</i> it shows the client ID and secret. Paste both into the fields here and press <i>Next</i> to save them before you close it: Google shows the secret only once.</>,
      how: [
        <>Press <i>Create client</i>, choose the type <b>Desktop app</b> ({brand} runs on your computer), then <i>Create</i>.</>,
        <>Leave Google's dialog open. Copy the ID into the field below, then the secret into its field, press <i>Next</i> to save them, and only then close the dialog.</>,
        "Closed it too early? Create another client and use its ID and secret.",
      ],
      short: <><i>Create client</i>, type <b>Desktop app</b>. Paste both here.</>,
      links: <Link href="https://console.cloud.google.com/auth/clients">Clients</Link>,
      fields: clientFields,
    },
  ];
  const list = parts.filter((p) => setup || !p.setupOnly);
  const warning = (text: ReactNode) => (text ? <div className="wz-warn" role="note"><TriangleAlert /><span>{text}</span></div> : null);

  /** Saves the client typed into the fields; true when there's one to go on with. */
  const saveClient = async () => {
    if (!id.trim() && !secret.trim()) { if (s.clientId) return true; setNote("Paste the client ID and secret first."); return false; }
    try { onStatus(await put<GoogleStatus>("/api/google/client", { id, secret })); setId(""); setSecret(""); setNote(""); return true; }
    catch (e) { setNote((e as Error).message); return false; }
  };
  const signIn = async () => {
    setNote("");
    try {
      const { url } = await post<{ url: string }>("/api/google/gmail/signin", { drive, cloud });
      window.open(url, "_blank", "noopener");
      onStatus(await api<GoogleStatus>("/api/google"));
    } catch (e) { setNote((e as Error).message); }
  };

  const connected = !s.signingIn && JSON.stringify(s.accounts) !== before.current && s.accounts.some((a) => !a.expired);
  const steps: { id: string; title: string; body: ReactNode; next?: () => Promise<boolean> }[] = [
    ...(mode === "quick" ? [{
      id: "checklist", title: "Checklist", next: saveClient,
      body: <>{list.map((p) => <div key={p.id}>{warning(p.warn)}</div>)}<ol className="wz-list">{list.map((p) => <li key={p.id}><b>{p.title}</b><p>{p.short}</p><p className="wz-links">{p.links}</p>{p.fields}</li>)}</ol></>,
    }] : [
      ...(setup ? [{
        id: "intro", title: "Before you start",
        body: <>
          <p>To show your mail, and to lend the apps you choose your Gmail or Google Drive, {brand} needs your permission at Google. It comes without an app of its own there, so you make a small private one, which only you control.</p>
          <ul>
            <li><b>What you'll do:</b> click through a few pages on Google's site, then copy two codes back here and sign in.</li>
            <li><b>How long:</b> about 5 to 10 minutes, once. You can close this window and carry on later.</li>
            <li><b>Cost:</b> nothing. No payment details are needed.</li>
          </ul>
          <p>Keep this window open next to Google's tab. Each step has a button that opens the right page. Google renames its menus now and then, so a label may differ a little.</p>
        </>,
      }] : []),
      ...list.map((p) => ({
        id: p.id, title: p.title, next: p.id === "client" ? saveClient : undefined,
        body: <>
          {warning(p.warn)}
          <dl className="wz-explain"><dt>What this is</dt><dd>{p.what}</dd><dt>Why you need it</dt><dd>{p.why}</dd></dl>
          <p className="wz-links">{p.links}</p>
          <ol className="wz-how">{p.how.map((x, i) => <li key={i}>{x}</li>)}</ol>
          {p.fields}
        </>,
      })),
    ]),
    {
      id: "signin", title: "Sign in",
      body: <>
        {connected && <p className="wz-done"><Check /> <b>Connected.</b></p>}
        {s.accounts.length > 0 && <div className="wz-accounts">{s.accounts.map((a) => (
          <span key={a.email}><b>{a.email}</b> {a.expired ? "signed out by Google: sign in again" : `connected, ${a.drive ? "with" : "without"} Google Drive${a.cloud ? ", with its Google Cloud projects" : ""}`}</span>
        ))}</div>}
        <p>{s.accounts.length ? "To connect another account, or one of these again (with Google Drive or its Google Cloud projects, or because Google signed it out): a" : "A"} new tab opens Google's page. Sign in. Google warns that the app isn't verified, because it's your own private app: press <i>Advanced</i>, then <i>Go to … (unsafe)</i>, and then <b>tick every box</b> (“Select all”): they are the permissions asked for, and Google leaves them unticked.</p>
        <label className="check"><input type="checkbox" checked={drive} onChange={(e) => setDrive(e.target.checked)} />
          <span>With Google Drive, for apps <span className="muted">The apps you grant Drive use this account's Google Drive and then need no Google sign-in of their own (the trip planner syncs trips there). {brand} itself doesn't touch Drive. Google offers no narrower permission than the whole Drive for shared folders.</span></span></label>
        <label className="check"><input type="checkbox" checked={cloud} onChange={(e) => setCloud(e.target.checked)} />
          <span>With its Google Cloud projects, read-only, for apps <span className="muted">The apps you grant it can look at (never change) this account's Google Cloud projects: the trip planner reads your Gemini key's exact limits there. Tick it for the account that owns the Gemini key's project.</span></span></label>
        <span className="muted wz-small">Mail: {brand} reads and organises it and sends what you write, only ever when you press Send. Apps you grant Gmail can only read.</span>
        <div className="row">
          <button type="button" className="btn primary" disabled={!s.clientId} onClick={signIn}><KeyRound /> {s.signingIn ? "Open the page again" : "Sign in with Google"}</button>
          {s.signingIn && <span className="muted"><span className="sx-spin" /> Waiting for you to finish in the other tab…</span>}
          {!s.clientId && <span className="muted">Save the client first (the step before this one).</span>}
        </div>
        {s.signInError && <span className="warn"><TriangleAlert /> {s.signInError}</span>}
        <span className="muted wz-small">“Access blocked: … has not completed the Google verification process”? The app isn't published yet (the “Publish it” step).</span>
      </>,
    },
  ];
  const found = steps.findIndex((x) => x.id === current), i = Math.max(0, found), step = steps[i], last = i === steps.length - 1;
  const go = (to: string) => { setNote(""); setCurrent(to); keep(STEP_KEY, to); };
  const close = () => { if (connected) keep(STEP_KEY, ""); onClose(); };

  return (
    <dialog ref={dialog} className="wz-dialog" onClose={close} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="wz-in">
        <button type="button" className="icon-btn wz-x" title="Close" onClick={() => dialog.current?.close()}><X /></button>
        {!mode ? <>
          <p className="wz-for">Connect Google</p>
          <h3>Have you done this before?</h3>
          <div className="wz-body">
            <p>Google needs a one-time setup: you make a free, private app there that lets {brand} reach your account. How much help do you want?</p>
            <div className="wz-options">
              {([["guided", "I'm new to this", "One step at a time, with what you're looking at and why you're doing it."], ["quick", "I know the Google Cloud Console", "A short checklist with every link and value on one page."]] as const).map(([m, name, text]) => (
                <button type="button" key={m} className="wz-option" onClick={() => { setMode(m); keep(MODE_KEY, m); go(""); }}><b>{name}</b><span>{text}</span></button>
              ))}
            </div>
          </div>
        </> : <>
          <p className="wz-for">Connect Google · step {i + 1} of {steps.length}</p>
          <div className="wz-bar">{steps.map((x, n) => <button type="button" key={x.id} className={`wz-dot${n < i ? " past" : n === i ? " on" : ""}`} title={x.title} onClick={() => go(x.id)} />)}</div>
          <h3>{step.title}</h3>
          <div className="wz-body">{step.body}</div>
          {note && <span className="warn wz-note"><TriangleAlert /> {note}</span>}
          <div className="wz-acts">
            <button type="button" className="btn" onClick={() => { if (i) go(steps[i - 1].id); else { setMode(""); setNote(""); } }}>Back</button>
            {s.clientId && !all && <button type="button" className="link-btn" onClick={() => { setAll(true); go(""); }}>Show every setup step</button>}
            <span className="fill" />
            {last ? <button type="button" className={`btn${connected ? " primary" : ""}`} onClick={() => dialog.current?.close()}>{connected ? "Done" : "Close"}</button>
              : <button type="button" className="btn primary" onClick={async () => { if (step.next && !await step.next()) return; go(steps[i + 1].id); }}>Next</button>}
          </div>
        </>}
      </div>
    </dialog>
  );
}
