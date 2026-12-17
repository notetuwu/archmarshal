// Settings → Phone (server/remote/): Archmarshal on the person's phone, through Tailscale (their own private network,
// which gives the computer an https address only their devices reach). Phone access on or off, pairing a phone with a
// code that's shown as a QR code and a link, the paired phones, and one button that sets Tailscale up (server/remote/).
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, LoaderCircle, QrCode, Wand2 } from "lucide-react";
import { api, post, put } from "../../../api";
import type { Remote } from "./types";
import { PairCode } from "./PairCode";
import { PhoneDevices } from "./PhoneDevices";

export function PhoneSettings({ onNote }: { onNote: (n: string) => void }) {
  const { t } = useTranslation("settings");
  const [r, setR] = useState<Remote | null>(null),
    [code, setCode] = useState<{ link: string; until: number } | null>(null),
    [busy, setBusy] = useState(false);
  // (Opened on the phone: this page is the computer's own, and its server says so.)
  const away = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const look = useCallback(() => {
    if (away) return;
    api<Remote>("/api/remote").then(setR, (e) => onNote((e as Error).message));
  }, [onNote, away]);
  useEffect(() => {
    look();
  }, [look]);
  useEffect(() => {
    if (!code) return;
    const end = setTimeout(() => setCode(null), code.until - Date.now());
    const t2 = setInterval(look, 4000);
    return () => {
      clearTimeout(end);
      clearInterval(t2);
    };
  }, [code, look]);
  // (Paired meanwhile: the code was used, so it goes.)
  useEffect(() => {
    if (code && r && !r.pairing) setCode(null);
  }, [r, code]);
  // (What the server says of the code is read first: the code goes once the server no longer has it, that is when it was used.)
  const pair = useCallback(async () => {
    try {
      const p = await post<{ token: string; until: number }>("/api/remote/pair", {});
      const now = await api<Remote>("/api/remote");
      setR(now);
      setCode({
        link: `${now.tailscale.name ? `https://${now.tailscale.name}` : location.origin}/#pair=${p.token}`,
        until: p.until,
      });
    } catch (e) {
      onNote((e as Error).message);
    }
  }, [onNote]);
  // Setting up: what it's at is looked at every second and a half; once it's done, the code comes by itself.
  const st = r?.setup ?? null,
    working = !!st && st.step !== "done" && st.step !== "failed",
    was = useRef(false);
  useEffect(() => {
    if (!working) return;
    const i = setInterval(look, 1500);
    return () => clearInterval(i);
  }, [working, look]);
  useEffect(() => {
    if (was.current && st?.step === "done") void pair();
    was.current = working;
  }, [working, st?.step, pair]);
  const start = async () => {
    setBusy(true);
    try {
      await post("/api/remote/setup", { port: Number(location.port) || 443 });
      look();
    } catch (e) {
      onNote((e as Error).message);
    }
    setBusy(false);
  };
  if (away) return <p className="lead">{t("phone.onComputer")}</p>;
  if (!r)
    return (
      <p className="muted">
        <LoaderCircle className="spin" />
      </p>
    );
  const host = r.tailscale.name,
    ready = !!host && r.tailscale.serving;
  return (
    <>
      <p className="lead">{t("phone.lead")}</p>
      <div className="box">
        <label className="check">
          <input
            type="checkbox"
            checked={r.on}
            onChange={async (e) => {
              await put("/api/remote", { on: e.target.checked }).catch(() => {});
              onNote(t("common:actions.saved"));
              look();
            }}
          />{" "}
          {t("phone.on")}
        </label>
        <span className="muted small">{t("phone.onHint")}</span>
      </div>

      <h2>{t("phone.steps")}</h2>
      <div className="box ph-steps">
        <div className="src">
          <b>{t("phone.step1")}</b>
          {working ? (
            <span className="row">
              <LoaderCircle className="spin" /> {t(`phone.at.${st!.step}`)}
            </span>
          ) : ready ? (
            <span className="state up">{host}</span>
          ) : (
            <button className="btn small primary" disabled={busy} onClick={start}>
              <Wand2 /> {t("phone.setup")}
            </button>
          )}
          <small>
            {working ? (
              <>
                {t(`phone.atHint.${st!.step}`)}
                {st!.link && (
                  <>
                    {" "}
                    <a className="link-btn" href={st!.link} target="_blank" rel="noreferrer">
                      {t("phone.openAgain")} <ExternalLink />
                    </a>
                  </>
                )}
              </>
            ) : ready ? (
              <>
                {st?.step === "failed" ? <span className="warn">{st.error}</span> : t("phone.step1Done")}{" "}
                <button className="link-btn" disabled={busy} onClick={start}>
                  {t("phone.checkAgain")}
                </button>
              </>
            ) : st?.step === "failed" ? (
              <span className="warn">{st.error}</span>
            ) : (
              t("phone.step1Hint")
            )}
          </small>
        </div>
        <div className="src">
          <b>{t("phone.step2")}</b>
          <small>
            {t("phone.step2Hint")}{" "}
            <a
              className="link-btn"
              href="https://apps.apple.com/app/tailscale/id1470499037"
              target="_blank"
              rel="noreferrer"
            >
              App Store <ExternalLink />
            </a>{" "}
            <a
              className="link-btn"
              href="https://play.google.com/store/apps/details?id=com.tailscale.ipn"
              target="_blank"
              rel="noreferrer"
            >
              Google Play <ExternalLink />
            </a>
          </small>
        </div>
        <div className="src">
          <b>{t("phone.step3")}</b>
          <button className="btn small" disabled={!r.on || !ready} onClick={pair}>
            <QrCode /> {t("phone.pair")}
          </button>
          <small>{!ready ? t("phone.step3NoHost") : !r.on ? t("phone.step3Off") : t("phone.step3Hint")}</small>
        </div>
        {code && <PairCode code={code} />}
      </div>

      <PhoneDevices devices={r.devices} look={look} />
    </>
  );
}
