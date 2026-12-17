// Connecting Google, one step per screen, in a window over Settings → Accounts: each person uses their own free app
// ("client") at Google, so the steps make it, paste its ID and secret here, and sign in. It first asks how much help
// is wanted: guided, for a first time (one thing per screen: what the page is, why it's needed, what to press), or a
// short checklist for people who know the Google Cloud Console. With a client already saved, only what's still needed
// is shown (the APIs, signing in). The way chosen and the step it was on are remembered. This is the trip planner's
// guide (its web/src/settings/connect-wizard.ts and google-steps.ts), moved here.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, TriangleAlert, X } from "lucide-react";
import type { GoogleStatus } from "../shared/types";
import { Trans, useTranslation } from "react-i18next";
import { api, post, put } from "./api";

type Mode = "guided" | "quick";
interface Part {
  id: string;
  title: string;
  /** Left out when a client is saved already. */
  setupOnly?: boolean;
  /** Guided: what the page is, why this is needed, and what to do there. */
  what: ReactNode;
  why: ReactNode;
  how: ReactNode[];
  /** What can't be undone, shown in a box at the top of the screen. */
  warn?: ReactNode;
  /** Quick: the whole step in a line or two. */
  short: ReactNode;
  links: ReactNode;
  /** Values to copy or fields to fill, below the instructions. */
  fields?: ReactNode;
}

const Link = ({ href, children }: { href: string; children: string }) => (
  <a className="btn small" href={href} target="_blank" rel="noreferrer">
    {children} <ExternalLink />
  </a>
);
const ApiPage = ({ id, name }: { id: string; name: string }) => (
  <Link href={`https://console.cloud.google.com/apis/library/${id}`}>{name}</Link>
);
function Copyable({ text }: { text: string }) {
  const { t } = useTranslation("settings");
  const [done, setDone] = useState(false);
  return (
    <span className="wz-copy">
      <code>{text}</code>
      <button
        type="button"
        className="icon-btn"
        title={t("common:actions.copy")}
        onClick={() =>
          navigator.clipboard.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          })
        }
      >
        {done ? <Check /> : <Copy />}
      </button>
    </span>
  );
}
/** A box of Google's form, under the name Google gives it: what to paste there, or why it stays empty. */
const Box = ({ name, value, note }: { name: ReactNode; value?: string; note?: string }) => (
  <div className="wz-box">
    <span>{name}</span>
    {value ? <Copyable text={value} /> : <i>{note}</i>}
  </div>
);
/** The markup the guide's sentences may hold. */
const MARKS = { b: <b />, i: <i />, code: <code /> };

const HOME = "https://github.com/notetuwu/trip-planner",
  PRIVACY = "https://github.com/notetuwu/trip-planner/blob/main/PRIVACY.md";

const STEP_KEY = "archmarshal-google-step",
  MODE_KEY = "archmarshal-google-mode";
const kept = (key: string) => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};
const keep = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* private window */
  }
};

interface Props {
  brand: string;
  status: GoogleStatus;
  /** An app in the list would use Google Drive: connecting asks for it unless unticked. */
  wantsDrive: boolean;
  /** An app in the list would read the account's Google Cloud projects (a Gemini key's exact limits). */
  wantsCloud: boolean;
  /** The step to open at ("signin" to connect an account, "client" to change the client); "" starts where it was left. */
  at: string;
  onStatus: (s: GoogleStatus) => void;
  onClose: () => void;
}

export function GoogleGuide({ brand, status: s, wantsDrive, wantsCloud, at, onStatus, onClose }: Props) {
  const { t } = useTranslation("settings");
  /** A sentence of the guide, with its markup. */
  const T = (key: string, values?: Record<string, unknown>) => (
    <Trans t={t} i18nKey={key} values={{ brand, ...values }} components={MARKS} />
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [mode, setMode] = useState<Mode | "">(() =>
    s.clientId || at ? (kept(MODE_KEY) === "quick" ? "quick" : "guided") : "",
  );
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
    const timer = setInterval(
      () =>
        api<GoogleStatus>("/api/google")
          .then(onStatus)
          .catch(() => {}),
      1500,
    );
    return () => clearInterval(timer);
  }, [s.signingIn, onStatus]);

  const setup = all || !s.clientId;
  const clientFields = (
    <>
      <label className="field">
        {t("accounts.client.id")}
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="…apps.googleusercontent.com"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label className="field">
        {t("accounts.client.secret")}
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="GOCSPX-…"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {s.clientId && <span className="muted wz-small">{t("guide.client.keep")}</span>}
    </>
  );
  const parts: Part[] = [
    {
      id: "project",
      title: t("guide.project.title"),
      setupOnly: true,
      what: T("guide.project.what"),
      why: T("guide.project.why"),
      how: [T("guide.project.how1"), T("guide.project.how2"), T("guide.project.how3"), T("guide.project.how4")],
      short: T("guide.project.short"),
      links: <Link href="https://console.cloud.google.com/">{t("guide.project.link")}</Link>,
    },
    {
      id: "apis",
      title: apis > 1 ? t("guide.apis.titleMany", { count: apis }) : t("guide.apis.titleOne"),
      what: apis > 1 ? T("guide.apis.whatMany") : T("guide.apis.whatOne"),
      why: (
        <>
          {apis > 1 ? T("guide.apis.whyMany") : T("guide.apis.whyOne")}
          {drive && <> {T("guide.apis.whyDrive")}</>}
          {cloud && <> {T("guide.apis.whyCloud")}</>}
        </>
      ),
      how: [apis > 1 ? T("guide.apis.howMany") : T("guide.apis.howOne")],
      short: apis > 1 ? T("guide.apis.shortMany") : T("guide.apis.shortOne"),
      links: (
        <>
          <ApiPage id="gmail.googleapis.com" name="Gmail API" />
          {drive && <ApiPage id="drive.googleapis.com" name="Google Drive API" />}
          {cloud && (
            <>
              <ApiPage id="serviceusage.googleapis.com" name="Service Usage API" />
              <ApiPage id="cloudbilling.googleapis.com" name="Cloud Billing API" />
            </>
          )}
        </>
      ),
    },
    {
      id: "brand",
      title: t("guide.brand.title"),
      setupOnly: true,
      what: T("guide.brand.what"),
      why: T("guide.brand.why"),
      how: [
        T("guide.brand.how1"),
        T("guide.brand.how2"),
        T("guide.brand.how3"),
        T("guide.brand.how4"),
        T("guide.brand.how5"),
        T("guide.brand.how6"),
      ],
      short: T("guide.brand.short"),
      links: <Link href="https://console.cloud.google.com/auth/branding">{t("guide.brand.link")}</Link>,
    },
    {
      id: "domain",
      title: t("guide.domain.title"),
      setupOnly: true,
      what: T("guide.domain.what"),
      why: T("guide.domain.why"),
      how: [T("guide.domain.how1"), T("guide.domain.how2"), T("guide.domain.how3"), T("guide.domain.how4")],
      short: T("guide.domain.short"),
      links: <Link href="https://console.cloud.google.com/auth/branding">{t("guide.brand.link")}</Link>,
      fields: (
        <>
          <div className="wz-form">
            <h4>{t("guide.domain.appDomain")}</h4>
            <Box name={t("guide.domain.homePage")} value={HOME} />
            <Box name={t("guide.domain.privacy")} value={PRIVACY} />
            <Box name={t("guide.domain.terms")} note={t("guide.domain.leaveEmpty")} />
            <h4>{t("guide.domain.authorized")}</h4>
            <Box name={T("guide.domain.addDomain")} value="github.com" />
          </div>
          <details className="fold">
            <summary>{t("guide.domain.help.title")}</summary>
            <ul className="wz-help">
              <li>{T("guide.domain.help.find")}</li>
              <li>{T("guide.domain.help.domainRed")}</li>
              <li>{T("guide.domain.help.linkRed")}</li>
              <li>{T("guide.domain.help.save")}</li>
              <li>{T("guide.domain.help.verify")}</li>
            </ul>
          </details>
        </>
      ),
    },
    {
      id: "publish",
      title: t("guide.publish.title"),
      setupOnly: true,
      what: T("guide.publish.what"),
      why: T("guide.publish.why"),
      how: [T("guide.publish.how1"), T("guide.publish.how2")],
      short: T("guide.publish.short"),
      links: <Link href="https://console.cloud.google.com/auth/audience">{t("guide.publish.link")}</Link>,
    },
    {
      id: "client",
      title: t("guide.client.title"),
      setupOnly: true,
      what: T("guide.client.what"),
      why: T("guide.client.why"),
      warn: T("guide.client.warn"),
      how: [T("guide.client.how1"), T("guide.client.how2"), T("guide.client.how3")],
      short: T("guide.client.short"),
      links: <Link href="https://console.cloud.google.com/auth/clients">{t("guide.client.link")}</Link>,
      fields: clientFields,
    },
  ];
  const list = parts.filter((p) => setup || !p.setupOnly);
  const warning = (text: ReactNode) =>
    text ? (
      <div className="wz-warn" role="note">
        <TriangleAlert />
        <span>{text}</span>
      </div>
    ) : null;

  /** Saves the client typed into the fields; true when there's one to go on with. */
  const saveClient = async () => {
    if (!id.trim() && !secret.trim()) {
      if (s.clientId) return true;
      setNote(t("guide.client.pasteFirst"));
      return false;
    }
    try {
      onStatus(await put<GoogleStatus>("/api/google/client", { id, secret }));
      setId("");
      setSecret("");
      setNote("");
      return true;
    } catch (e) {
      setNote((e as Error).message);
      return false;
    }
  };
  const signIn = async () => {
    setNote("");
    try {
      const { url } = await post<{ url: string }>("/api/google/gmail/signin", { drive, cloud });
      window.open(url, "_blank", "noopener");
      onStatus(await api<GoogleStatus>("/api/google"));
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  const connected = !s.signingIn && JSON.stringify(s.accounts) !== before.current && s.accounts.some((a) => !a.expired);
  const steps: { id: string; title: string; body: ReactNode; next?: () => Promise<boolean> }[] = [
    ...(mode === "quick"
      ? [
          {
            id: "checklist",
            title: t("guide.checklist"),
            next: saveClient,
            body: (
              <>
                {list.map((p) => (
                  <div key={p.id}>{warning(p.warn)}</div>
                ))}
                <ol className="wz-list">
                  {list.map((p) => (
                    <li key={p.id}>
                      <b>{p.title}</b>
                      <p>{p.short}</p>
                      <p className="wz-links">{p.links}</p>
                      {p.fields}
                    </li>
                  ))}
                </ol>
              </>
            ),
          },
        ]
      : [
          ...(setup
            ? [
                {
                  id: "intro",
                  title: t("guide.intro.title"),
                  body: (
                    <>
                      <p>{T("guide.intro.why")}</p>
                      <ul>
                        <li>{T("guide.intro.what")}</li>
                        <li>{T("guide.intro.time")}</li>
                        <li>{T("guide.intro.cost")}</li>
                      </ul>
                      <p>{T("guide.intro.tabs")}</p>
                    </>
                  ),
                },
              ]
            : []),
          ...list.map((p) => ({
            id: p.id,
            title: p.title,
            next: p.id === "client" ? saveClient : undefined,
            body: (
              <>
                {warning(p.warn)}
                <dl className="wz-explain">
                  <dt>{t("guide.whatThis")}</dt>
                  <dd>{p.what}</dd>
                  <dt>{t("guide.whyThis")}</dt>
                  <dd>{p.why}</dd>
                </dl>
                <p className="wz-links">{p.links}</p>
                <ol className="wz-how">
                  {p.how.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
                {p.fields}
              </>
            ),
          })),
        ]),
    {
      id: "signin",
      title: t("guide.signin.title"),
      body: (
        <>
          {connected && (
            <p className="wz-done">
              <Check /> <b>{t("guide.signin.connected")}</b>
            </p>
          )}
          {s.accounts.length > 0 && (
            <div className="wz-accounts">
              {s.accounts.map((a) => (
                <span key={a.email}>
                  <b>{a.email}</b>{" "}
                  {a.expired
                    ? t("guide.signin.expired")
                    : a.drive
                      ? a.cloud
                        ? t("guide.signin.withDriveCloud")
                        : t("guide.signin.withDrive")
                      : a.cloud
                        ? t("guide.signin.withCloud")
                        : t("guide.signin.withoutDrive")}
                </span>
              ))}
            </div>
          )}
          <p>{T("guide.signin.steps")}</p>
          <label className="check">
            <input type="checkbox" checked={drive} onChange={(e) => setDrive(e.target.checked)} />
            <span>
              {t("guide.signin.drive")} <span className="muted">{t("guide.signin.driveHint", { brand })}</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={cloud} onChange={(e) => setCloud(e.target.checked)} />
            <span>
              {t("guide.signin.cloud")} <span className="muted">{t("guide.signin.cloudHint")}</span>
            </span>
          </label>
          <span className="muted wz-small">{t("guide.signin.mail", { brand })}</span>
          <div className="row">
            <button type="button" className="btn primary" disabled={!s.clientId} onClick={signIn}>
              <KeyRound /> {s.signingIn ? t("guide.signin.again") : t("guide.signin.button")}
            </button>
            {s.signingIn && (
              <span className="muted">
                <span className="sx-spin" /> {t("accounts.waiting")}
              </span>
            )}
            {!s.clientId && <span className="muted">{t("guide.signin.noClient")}</span>}
          </div>
          {s.signInError && (
            <span className="warn">
              <TriangleAlert /> {s.signInError}
            </span>
          )}
          <span className="muted wz-small">{t("guide.signin.blocked")}</span>
        </>
      ),
    },
  ];
  const found = steps.findIndex((x) => x.id === current),
    i = Math.max(0, found),
    step = steps[i],
    last = i === steps.length - 1;
  const go = (to: string) => {
    setNote("");
    setCurrent(to);
    keep(STEP_KEY, to);
  };
  const close = () => {
    if (connected) keep(STEP_KEY, "");
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className="wz-dialog"
      onClose={close}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="wz-in">
        <button
          type="button"
          className="icon-btn wz-x"
          title={t("common:actions.close")}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        {!mode ? (
          <>
            <p className="wz-for">{t("guide.for")}</p>
            <h3>{t("guide.mode.title")}</h3>
            <div className="wz-body">
              <p>{t("guide.mode.about", { brand })}</p>
              <div className="wz-options">
                {(
                  [
                    ["guided", "guide.mode.guided", "guide.mode.guidedHint"],
                    ["quick", "guide.mode.quick", "guide.mode.quickHint"],
                  ] as const
                ).map(([m, name, text]) => (
                  <button
                    type="button"
                    key={m}
                    className="wz-option"
                    onClick={() => {
                      setMode(m);
                      keep(MODE_KEY, m);
                      go("");
                    }}
                  >
                    <b>{t(name)}</b>
                    <span>{t(text)}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <p className="wz-for">{t("guide.stepOf", { step: i + 1, count: steps.length })}</p>
            <div className="wz-bar">
              {steps.map((x, n) => (
                <button
                  type="button"
                  key={x.id}
                  className={`wz-dot${n < i ? " past" : n === i ? " on" : ""}`}
                  title={x.title}
                  onClick={() => go(x.id)}
                />
              ))}
            </div>
            <h3>{step.title}</h3>
            <div className="wz-body">{step.body}</div>
            {note && (
              <span className="warn wz-note">
                <TriangleAlert /> {note}
              </span>
            )}
            <div className="wz-acts">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (i) go(steps[i - 1].id);
                  else {
                    setMode("");
                    setNote("");
                  }
                }}
              >
                {t("common:actions.back")}
              </button>
              {s.clientId && !all && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setAll(true);
                    go("");
                  }}
                >
                  {t("guide.allSteps")}
                </button>
              )}
              <span className="fill" />
              {last ? (
                <button
                  type="button"
                  className={`btn${connected ? " primary" : ""}`}
                  onClick={() => dialog.current?.close()}
                >
                  {connected ? t("guide.done") : t("common:actions.close")}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  onClick={async () => {
                    if (step.next && !(await step.next())) return;
                    go(steps[i + 1].id);
                  }}
                >
                  {t("guide.next")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
