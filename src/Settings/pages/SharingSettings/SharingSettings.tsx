// Settings → Sharing (server/share/): folders shared with other people over the internet, and the one button that
// sets Tailscale Funnel up for them — the same automatic process the phone's has (src/Settings/pages/PhoneSettings/,
// server/remote/): Tailscale installed by itself if it's missing, the page it opens on its own, then the check
// that the public address answers. Once it's on: Pause (nobody outside gets in, everything stays as it is) and Resume,
// and at the end Stop sharing, which takes everyone's access away. Every share, with its folder, address and what they
// may do, and Remove.
import { askConfirm } from "../../../Ask";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, LoaderCircle, Pause, Play, Unplug, Wand2 } from "lucide-react";
import {
  appLinkRevoke,
  shareDel,
  shareList,
  sharePause,
  shareResetUploads,
  shareSetup,
  shareStop,
  type SharesState,
} from "../../../drive/api";
import { SharesBox } from "./SharesBox";
import { AppLinksBox } from "./AppLinksBox";

export function SharingSettings({ onNote }: { onNote: (n: string) => void }) {
  const { t } = useTranslation("share");
  const [shared, setShared] = useState<SharesState | null>(null);
  const [busy, setBusy] = useState(false);
  const look = useCallback(() => {
    shareList().then(setShared, (e) => onNote((e as Error).message));
  }, [onNote]);
  useEffect(() => {
    look();
  }, [look]);
  // (While setup works, what it's at is looked at every second and a half, as the phone's does.)
  const st = shared?.funnel.setup ?? null;
  const working = !!st && st.step !== "done" && st.step !== "failed";
  useEffect(() => {
    if (!working) return;
    const i = setInterval(look, 1500);
    return () => clearInterval(i);
  }, [working, look]);
  const setup = () => {
    setBusy(true);
    shareSetup()
      .then(look, (e) => onNote((e as Error).message))
      .finally(() => setBusy(false));
  };
  const resetUploads = async (email: string) => {
    await shareResetUploads(email).catch((e) => onNote((e as Error).message));
    look();
  };
  const remove = async (id: string) => {
    await shareDel(id).catch((e) => onNote((e as Error).message));
    look();
  };
  const revoke = async (id: string) => {
    await appLinkRevoke(id).catch((e) => onNote((e as Error).message));
    look();
  };
  // (Whole keys per step, as docs/i18n.md asks; only a step under way is ever shown.)
  const AT: Record<string, string> = {
    check: t("settings.at.check"),
    install: t("settings.at.install"),
    signin: t("settings.at.signin"),
    enable: t("settings.at.enable"),
    verify: t("settings.at.verify"),
  };
  const HINT: Record<string, string> = {
    check: t("settings.atHint.check"),
    install: t("settings.atHint.install"),
    signin: t("settings.atHint.signin"),
    enable: t("settings.atHint.enable"),
    verify: t("settings.atHint.verify"),
  };
  const address = shared?.funnel.address || "",
    paused = !!shared?.funnel.paused,
    closing = !!shared?.funnel.closing;
  // (Pausing waits for Tailscale to take the address down: a few seconds.)
  const close = (how: () => Promise<unknown>) => {
    setBusy(true);
    how()
      .then(look, (e) => {
        onNote((e as Error).message);
        look();
      })
      .finally(() => setBusy(false));
  };
  const stop = async () => {
    if (await askConfirm({ ask: t("settings.stopConfirm"), ok: t("settings.stop"), danger: true })) close(shareStop);
  };
  return (
    <>
      <p className="lead">
        {t("settings.lead")} {t("manage.private")}
      </p>

      <h2>{t("settings.access")}</h2>
      <div className="box ph-steps">
        <div className="src">
          {working ? (
            <span className="row">
              <LoaderCircle className="spin" /> {AT[st!.step]}
            </span>
          ) : paused ? (
            <>
              <b>{t("settings.paused")}</b>
              <button type="button" className="btn small primary" disabled={busy} onClick={setup}>
                <Play /> {t("settings.resume")}
              </button>
            </>
          ) : address ? (
            <>
              <b>{address}</b>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                title={t("settings.pauseTip")}
                onClick={() => close(sharePause)}
              >
                {busy ? <LoaderCircle className="spin" /> : <Pause />} {t("settings.pause")}
              </button>
            </>
          ) : (
            <button type="button" className="btn small primary" disabled={busy} onClick={setup}>
              <Wand2 /> {t("settings.setup")}
            </button>
          )}
          <small>
            {working ? (
              <>
                {HINT[st!.step]}
                {st!.link && (
                  <>
                    {" "}
                    <a className="link-btn" href={st!.link} target="_blank" rel="noreferrer">
                      {t("settings.openAgain")} <ExternalLink />
                    </a>
                  </>
                )}
              </>
            ) : paused ? (
              closing ? (
                <span className="warn">{t("settings.closing")}</span>
              ) : (
                t("settings.pausedHint")
              )
            ) : address ? (
              <>
                {t("settings.ready")}
                {shared?.locked === false && (
                  <>
                    {" "}
                    <span className="warn">{t("settings.unlocked")}</span>
                  </>
                )}
              </>
            ) : st?.step === "failed" ? (
              <span className="warn">{st.error}</span>
            ) : (
              t("settings.setupHint")
            )}
          </small>
        </div>
        {working && (
          <div className="src">
            <span className="muted">{t("settings.cancelHint")}</span>
            <button type="button" className="btn small" disabled={busy} onClick={() => close(sharePause)}>
              <Pause /> {t("settings.pause")}
            </button>
          </div>
        )}
      </div>

      <SharesBox shared={shared} remove={(id) => void remove(id)} resetUploads={(email) => void resetUploads(email)} />

      {/* Links for apps (server/share/applinks.ts): the owner's and the guests', each with Revoke. */}
      {shared && (shared.applinks?.length ?? 0) > 0 && (
        <AppLinksBox links={shared.applinks!} revoke={(id) => void revoke(id)} />
      )}

      {shared &&
        (shared.shares.length > 0 || (shared.applinks?.length ?? 0) > 0 || shared.funnel.on || shared.damaged) && (
          <>
            <h2>{t("settings.stop")}</h2>
            <div className="box ph-steps">
              <div className="src">
                <b>{t("settings.stopName")}</b>
                <button type="button" className="btn small" disabled={busy} onClick={stop}>
                  <Unplug /> {t("settings.stop")}
                </button>
                <small>{t("settings.stopHint")}</small>
              </div>
            </div>
          </>
        )}
    </>
  );
}
