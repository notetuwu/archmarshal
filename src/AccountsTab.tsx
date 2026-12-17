// Settings → Accounts: Google, for Gmail in the chat and in the apps opened inside, and Google Drive for the apps
// granted it. The person's own sign-in ID (a free "client" from the Google Cloud Console; GoogleGuide.tsx walks through
// making it and signing in), the accounts connected with it, and whether models over the internet may read mail.
import { askConfirm } from "./Ask";
import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Mail, Plus, Trash2, TriangleAlert } from "lucide-react";
import type { AppInfo, GoogleStatus } from "../shared/types";
import { useTranslation } from "react-i18next";
import { api, post, put } from "./api";
import { formatList } from "./i18n/format";
import { GoogleGuide } from "./GoogleGuide";

export function AccountsTab({ brand, apps }: { brand: string; apps: AppInfo[] }) {
  const { t } = useTranslation("settings");
  const [g, setG] = useState<GoogleStatus | null>(null);
  const [note, setNote] = useState("");
  /** A new client typed into the fields on the tab. */
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  /** The guide window: the step it opens at ("" where it was left, "signin", "client"); null when closed. */
  const [guide, setGuide] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api<GoogleStatus>("/api/google")
        .then(setG)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!g) return null;

  const tripRunning = apps.some((a) => a.id === "trip" && a.running);
  /** The apps that would use Google Drive and were granted it. */
  const driveApps = apps
    .filter((a) => a.enabled && (a.wants || []).includes("drive") && a.grants.drive)
    .map((a) => a.name);
  const wantsDrive = apps.some((a) => (a.wants || []).includes("drive"));
  /** The same for reading the account's Google Cloud projects (a Gemini key's exact limits). */
  const cloudApps = apps
    .filter((a) => a.enabled && (a.wants || []).includes("cloud") && a.grants.cloud)
    .map((a) => a.name);
  const wantsCloud = cloudApps.length > 0;
  /** What the apps were granted that no connected account has. */
  const missingDrive = driveApps.length > 0 && !g.driveEmail,
    missingCloud = cloudApps.length > 0 && !g.cloudEmail;
  const missing = [...(missingDrive ? driveApps : []), ...(missingCloud ? cloudApps : [])].filter(
    (x, n, all) => all.indexOf(x) === n,
  );
  const run = async (work: () => Promise<GoogleStatus | void>, done = "") => {
    setNote("");
    try {
      const s = await work();
      if (s) setG(s);
      else await load();
      setNote(done);
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  const saveClient = () =>
    run(async () => {
      const s = await put<GoogleStatus>("/api/google/client", { id, secret });
      setId("");
      setSecret("");
      return s;
    }, t("common:actions.saved"));
  /** Copies the saved client's ID or secret (asked of the server only now: the page doesn't keep the secret). */
  const copy = (what: "id" | "secret") =>
    run(
      async () => {
        const c = await api<{ id: string; secret: string }>("/api/google/client");
        await navigator.clipboard.writeText(c[what]);
      },
      what === "id" ? t("accounts.idCopied") : t("accounts.secretCopied"),
    );

  return (
    <>
      <h2>{t("accounts.title")}</h2>
      <div className="box">
        {missing.length > 0 && g.accounts.length > 0 && (
          <div className="wz-warn" role="note">
            <TriangleAlert />
            <span>
              <b>{t("accounts.missing.title")}</b>{" "}
              {missingDrive && missingCloud
                ? t("accounts.missing.both", { apps: formatList(missing) })
                : missingDrive
                  ? t("accounts.missing.drive", { apps: formatList(missing) })
                  : t("accounts.missing.cloud", { apps: formatList(missing) })}{" "}
              {t("accounts.missing.tick")}
              <span className="row" style={{ marginTop: 8 }}>
                <button className="btn primary small" onClick={() => setGuide("signin")}>
                  <KeyRound /> {t("accounts.signInAgain")}
                </button>
              </span>
            </span>
          </div>
        )}
        <div className="rows">
          {g.accounts.map((a) => (
            <div className="src" key={a.email}>
              <b>
                <Mail style={{ verticalAlign: "-0.15em" }} /> {a.email}
              </b>
              <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
                <span className={`state ${a.expired || a.readOnly ? "down" : "up"}`}>
                  {a.expired
                    ? t("accounts.state.expired")
                    : a.readOnly
                      ? t("accounts.state.readOnly")
                      : t("accounts.state.connected")}
                </span>
                {(a.expired || a.readOnly || (wantsDrive && !a.drive)) && (
                  <button className="btn small" disabled={!g.clientId} onClick={() => setGuide("signin")}>
                    {t("accounts.signInAgain")}
                  </button>
                )}
                <button
                  className="icon-btn"
                  title={t("removeNameTip", { name: a.email })}
                  onClick={() => run(() => post<GoogleStatus>("/api/google/gmail/signout", { email: a.email }))}
                >
                  <Trash2 />
                </button>
              </span>
              <small>
                {a.expired
                  ? t("accounts.expiredHint")
                  : a.readOnly
                    ? t("accounts.readOnlyHint")
                    : t("accounts.fullHint")}
                {a.drive ? (
                  g.driveEmail === a.email ? (
                    ` · ${t("accounts.driveUsed")}`
                  ) : (
                    <>
                      {" "}
                      · {t("accounts.hasDrive")}{" "}
                      <button
                        className="link-btn"
                        onClick={() => run(() => put<GoogleStatus>("/api/google/drive-account", { email: a.email }))}
                      >
                        {t("accounts.useDrive")}
                      </button>
                    </>
                  )
                ) : !a.readOnly && !a.expired ? (
                  ` · ${t("accounts.noDrive")}`
                ) : (
                  ""
                )}
                {a.cloud
                  ? g.cloudEmail === a.email
                    ? ` · ${t("accounts.cloudUsed")}`
                    : ` · ${t("accounts.hasCloud")}`
                  : ""}
              </small>
              {!a.readOnly && !a.expired && (
                <details className="fold" style={{ gridColumn: "1 / -1" }}>
                  <summary>{g.signatures[a.email] ? t("accounts.signature") : t("accounts.addSignature")}</summary>
                  <textarea
                    rows={3}
                    defaultValue={g.signatures[a.email] || ""}
                    placeholder={t("accounts.signaturePlaceholder")}
                    onBlur={(e) => {
                      const text = e.target.value.trim();
                      if (text !== (g.signatures[a.email] || ""))
                        run(async () => {
                          await put("/api/settings", { mail: { signatures: { [a.email]: text } } });
                        }, t("accounts.signatureSaved"));
                    }}
                  />
                </details>
              )}
            </div>
          ))}
          {!g.accounts.length && (
            <div className="src">
              <span className="muted">{t("accounts.none")}</span>
            </div>
          )}
        </div>
        <div className="row">
          <button className="btn primary small" onClick={() => setGuide(g.clientId ? "signin" : "")}>
            <Plus /> {g.signingIn ? t("accounts.waiting") : t("accounts.connect")}
          </button>
          {!g.clientId && (
            <span className="muted" style={{ fontSize: ".9em" }}>
              {t("accounts.connectHint")}
            </span>
          )}
          {g.signInError && (
            <span className="warn" style={{ fontSize: ".9em" }}>
              <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {g.signInError}
            </span>
          )}
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={g.mailToCloud}
            onChange={(e) =>
              run(async () => {
                await put("/api/settings", { mail: { cloud: e.target.checked } });
              })
            }
          />
          <span>
            {t("accounts.mailToCloud")} <span className="muted">{t("accounts.mailToCloudHint")}</span>
          </span>
        </label>
        <span className="muted small">{t("accounts.mailToNetwork")}</span>
        <details className="fold">
          <summary>{t("accounts.usedFor")}</summary>
          <span className="muted">{t("accounts.usedForText")}</span>
        </details>
      </div>

      <h2>{t("accounts.client.title")}</h2>
      <div className="box">
        <div className="box-head">
          <b>{t("accounts.client.yours")}</b>
          <span className={`state ${g.clientId ? "up" : ""}`}>
            {g.clientId ? t("accounts.client.saved") : t("accounts.client.notSet")}
          </span>
          <span className="fill" />
          {g.clientId && (
            <button
              className="link-btn"
              onClick={async () => {
                if (
                  await askConfirm({
                    ask: t("accounts.client.removeConfirm"),
                    ok: t("common:actions.remove"),
                    danger: true,
                  })
                )
                  run(() => api<GoogleStatus>("/api/google/client", { method: "DELETE" }));
              }}
            >
              {t("common:actions.remove")}
            </button>
          )}
        </div>
        {g.clientId ? (
          <span className="muted small">{t("accounts.client.about")}</span>
        ) : (
          <p className="lead">{t("accounts.client.lead", { brand })}</p>
        )}
        <div className="row">
          <button className={`btn small${g.clientId ? "" : " primary"}`} onClick={() => setGuide("")}>
            <KeyRound /> {g.clientId ? t("accounts.client.openGuide") : t("accounts.client.setUp")}
          </button>
          {tripRunning && !g.clientId && (
            <>
              <button
                className="btn small"
                onClick={() =>
                  run(
                    () => put<GoogleStatus>("/api/google/client", { fromPlanner: true }),
                    t("accounts.client.fromPlannerDone"),
                  )
                }
              >
                {t("accounts.client.fromPlanner")}
              </button>
              <span className="muted" style={{ fontSize: ".9em" }}>
                {t("accounts.client.fromPlannerHint")}
              </span>
            </>
          )}
        </div>
        {g.clientId && (
          <details className="fold">
            <summary>{t("accounts.client.idSecret")}</summary>
            <div className="rows">
              <div className="src">
                <b>{t("accounts.client.id")}</b>
                <button className="btn small" onClick={() => copy("id")}>
                  <Copy /> {t("common:actions.copy")}
                </button>
                <small>
                  <code>{g.clientId}</code>
                </small>
              </div>
              <div className="src">
                <b>{t("accounts.client.secret")}</b>
                <button className="btn small" onClick={() => copy("secret")}>
                  <Copy /> {t("common:actions.copy")}
                </button>
                <small>{t("accounts.client.secretHidden")}</small>
              </div>
            </div>
          </details>
        )}
        <details className="fold" open={!g.clientId}>
          <summary>{g.clientId ? t("accounts.client.change") : t("accounts.client.existing")}</summary>
          <div className="grid2">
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
                placeholder={g.clientId ? t("accounts.client.newSecret") : "GOCSPX-…"}
                autoComplete="off"
              />
            </label>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn small" disabled={!id.trim()} onClick={saveClient}>
              {t("accounts.client.save")}
            </button>
            {g.clientId && (
              <span className="muted" style={{ fontSize: ".88em" }}>
                {t("accounts.client.changeWarn")}
              </span>
            )}
          </div>
        </details>
      </div>
      {note && (
        <p className="muted" style={{ marginTop: 12 }}>
          {note}
        </p>
      )}
      {guide !== null && (
        <GoogleGuide
          brand={brand}
          status={g}
          wantsDrive={wantsDrive}
          wantsCloud={wantsCloud}
          at={guide}
          onStatus={setG}
          onClose={() => {
            setGuide(null);
            load();
          }}
        />
      )}
    </>
  );
}
