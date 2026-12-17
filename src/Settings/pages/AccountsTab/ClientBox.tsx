// Settings → Accounts, the person's own Google client: whether one is saved, the guide that makes one, copying its
// ID and secret, and pasting another.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, KeyRound } from "lucide-react";
import type { GoogleStatus } from "../../../../shared/types";
import { askConfirm } from "../../../Ask";
import { api, put } from "../../../api";
import type { Run } from "./GoogleAccounts";

interface Props {
  g: GoogleStatus;
  brand: string;
  /** The trip planner runs: its client can be taken over. */
  tripRunning: boolean;
  run: Run;
  setGuide: (at: string) => void;
}

export function ClientBox({ g, brand, tripRunning, run, setGuide }: Props) {
  const { t } = useTranslation("settings");
  /** A new client typed into the fields on the tab. */
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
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
    </>
  );
}
