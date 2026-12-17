// Settings → Sharing (server/share/): folders shared with other people over the internet, and the one button that
// sets Tailscale Funnel up for them — the same automatic process the phone's has (src/PhoneSettings.tsx,
// server/remote.ts): Tailscale installed by itself if it's missing, the page it opens on its own, then the check
// that the public address answers. Once it's on: Pause (nobody outside gets in, everything stays as it is) and Resume,
// and at the end Stop sharing, which takes everyone's access away. Every share, with its folder, address and what they
// may do, and Remove.
import { askConfirm } from "./Ask";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatList } from "./i18n/format";
import { ExternalLink, LoaderCircle, Pause, Play, Trash2, Unplug, Wand2 } from "lucide-react";
import {
  appLinkRevoke,
  fmtSize,
  fmtWhen,
  shareDel,
  shareList,
  sharePause,
  shareResetUploads,
  shareSetup,
  shareStop,
  type SharesState,
} from "./drive/api";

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

      <h2>{t("settings.shared")}</h2>
      <div className="box">
        <div className="rows">
          {shared === null ? (
            <p className="muted small">
              <LoaderCircle className="spin" />
            </p>
          ) : (
            <>
              {shared.shares.map((s) => (
                <div className="src" key={s.id}>
                  <b>{s.name}</b>
                  <span className="row end">
                    <button
                      type="button"
                      className="icon-btn"
                      title={t("props.removeTip", { email: s.email })}
                      onClick={() => void remove(s.id)}
                    >
                      <Trash2 />
                    </button>
                  </span>
                  <small>
                    {s.email} · {s.role === "upload" ? t("roleUpload") : t("roleView")}
                    {s.may?.length
                      ? ` + ${formatList(s.may.map((p) => (p === "delete" ? t("people.mayDelete") : p === "rename" ? t("people.mayRename") : p === "move" ? t("people.mayMove") : t("people.mayMkdir"))))}`
                      : ""}
                    {s.problem ? (
                      <>
                        {" "}
                        ·{" "}
                        <span className="warn" title={t("settings.goneTip", { problem: s.problem })}>
                          {t("settings.gone")}
                        </span>
                      </>
                    ) : null}
                    {/* (What they uploaded over the last day, and a reset of the day's limit.) */}
                    {shared.uploads?.[s.email] && (
                      <>
                        {" "}
                        ·{" "}
                        {t("settings.uploadedToday", {
                          count: shared.uploads[s.email].files,
                          size: fmtSize(shared.uploads[s.email].bytes),
                        })}{" "}
                        <button
                          type="button"
                          className="link-btn"
                          title={t("settings.resetUploadsTip", { email: s.email })}
                          onClick={() => void resetUploads(s.email)}
                        >
                          {t("settings.resetUploads")}
                        </button>
                      </>
                    )}
                  </small>
                </div>
              ))}
              {!shared.shares.length && (
                <div className="src">
                  {shared.damaged ? (
                    <span className="warn">{t("settings.damaged")}</span>
                  ) : (
                    <span className="muted">{t("settings.none")}</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Links for apps (server/share/applinks.ts): the owner's and the guests', each with Revoke. */}
      {shared && (shared.applinks?.length ?? 0) > 0 && (
        <>
          <h2>{t("applink.settings")}</h2>
          <p className="muted small">{t("applink.settingsHint")}</p>
          <div className="box">
            <div className="rows">
              {shared.applinks!.map((l) => (
                <div className="src" key={l.id}>
                  <b title={l.where}>
                    {l.label || t("applink.unnamed")} · {l.name}
                  </b>
                  <span className="row end">
                    <button
                      type="button"
                      className="btn small"
                      title={t("applink.revokeTip")}
                      onClick={() => void revoke(l.id)}
                    >
                      {t("applink.revoke")}
                    </button>
                  </span>
                  <small>
                    {l.by ? t("applink.byGuest", { email: l.by }) : t("applink.byOwner")} ·{" "}
                    {l.role === "edit"
                      ? t("applink.edit")
                      : l.role === "upload"
                        ? t("applink.upload")
                        : t("applink.view")}{" "}
                    · {l.where}
                    {" · "}
                    {l.lastUsed ? t("applink.usedOn", { when: fmtWhen(l.lastUsed) }) : t("applink.neverUsed")}
                    {l.problem ? (
                      <>
                        {" "}
                        ·{" "}
                        <span className="warn" title={l.problem}>
                          {t("applink.gone")}
                        </span>
                      </>
                    ) : null}
                  </small>
                </div>
              ))}
            </div>
          </div>
        </>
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
