// The first start's questions, asked once (Settings.side.asked): with AI or only the apps, then, without AI, the
// folder somebody shared and the apps in it, and what Archmarshal opens with. All of it can be changed later in
// Settings → Features, Apps and Start page.
import { AppWindow, ArrowRight, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SettingsView } from "../shared/types";
import { api, put } from "./api";
import type { Frame } from "./App/useFrame";
import { LinkField } from "./drive/LinkField";
import { Mark } from "./Mark";
import { DriveApps } from "./Settings/pages/AppsTab/DriveApps";
import { withAi } from "./Settings/pages/PartsPage";
import { StartPick } from "./Settings/pages/StartPick";
import { hasPage } from "./Sidebar/parts";
import "./first-start.css";

export function FirstStart({ f, settings }: { f: Frame; settings: SettingsView }) {
  const { t } = useTranslation("common");
  const box = useRef<HTMLDialogElement>(null);
  const [ai, setAi] = useState(true),
    [step, setStep] = useState<"use" | "apps">("use"),
    [app, setApp] = useState(""),
    [again, setAgain] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  const brand = settings.theme.brand;
  const fail = (e: unknown) => setError((e as Error).message);
  /** Keeps the answers. Closing the window keeps things as they are, and doesn't ask again. */
  const done = async (withApps: boolean) => {
    const start = withApps && picked ? { show: "app", app: picked } : undefined;
    // (The trip planner is in a fresh list, for who develops it: without AI and not there, it's only in the way.)
    const apps = withApps ? f.apps.filter((a) => a.builtIn || a.running).map((a) => a.url) : null;
    try {
      // (As it is now: an app may have been installed since this window opened.)
      const now = await api<SettingsView>("/api/settings");
      const s = await put<SettingsView>("/api/settings", {
        side: { ...(withApps ? withAi(now.side, false) : {}), asked: true },
        ...(start ? { start } : {}),
        ...(apps ? { apps: now.apps.filter((e) => e.start || apps.includes(e.url)) } : {}),
      });
      f.setSettings((was) => (was ? { ...s, theme: was.theme } : s));
      void f.refreshApps();
      if (picked && withApps) f.frames.openApp(picked);
    } catch (e) {
      fail(e);
    }
  };
  const choices = f.apps.filter(hasPage),
    picked = app || choices.filter((a) => !a.builtIn && a.running).at(-1)?.id || "drive";
  const card = (on: boolean, Icon: typeof AppWindow, title: string, about: string) => (
    <button
      type="button"
      className={`fs-card${ai === on ? " on" : ""}`}
      aria-pressed={ai === on}
      onClick={() => setAi(on)}
    >
      <Icon />
      <b>{title}</b>
      <span>{about}</span>
    </button>
  );
  return (
    <dialog
      ref={box}
      className="dialog wide fs"
      onCancel={(e) => {
        e.preventDefault();
        void done(false);
      }}
    >
      <div className="dialog-in">
        <div className="fs-head">
          <Mark />
          <h3>{step === "use" ? t("firstStart.title", { brand }) : t("firstStart.appsTitle")}</h3>
          <p className="muted">{t(step === "use" ? "firstStart.lead" : "firstStart.appsLead")}</p>
        </div>
        {step === "use" ? (
          <div className="fs-cards">
            {card(true, Sparkles, t("firstStart.all"), t("firstStart.allAbout"))}
            {card(false, AppWindow, t("firstStart.apps"), t("firstStart.appsAbout"))}
          </div>
        ) : (
          <>
            <LinkField
              onFail={fail}
              onAdded={() => {
                setError("");
                setAgain((n) => n + 1);
              }}
            />
            {again > 0 && <DriveApps again={again} onChanged={() => void f.refreshApps()} />}
            <div className="fs-start">
              <span>{t("firstStart.start", { brand })}</span>
              <StartPick
                words={{
                  pick: t("settings:start.pickApp"),
                  find: t("settings:start.findApp"),
                  none: t("settings:start.noMatchApp"),
                }}
                value={picked}
                items={choices.map((a) => ({ id: a.id, name: a.name }))}
                onChange={setApp}
                empty={t("settings:start.noApps")}
              />
            </div>
          </>
        )}
        {error && <span className="warn">{error}</span>}
        <div className="dialog-foot">
          {step === "apps" && (
            <button type="button" className="btn" onClick={() => setStep("use")}>
              {t("firstStart.back")}
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => (ai ? void done(false) : step === "use" ? setStep("apps") : void done(true))}
          >
            {step === "use" && !ai ? t("firstStart.next") : t("firstStart.done")} <ArrowRight />
          </button>
        </div>
      </div>
    </dialog>
  );
}
