// The apps' pages in the frame: each one loaded when first opened and kept behind the other views, the theme sent
// to them, what they tell the portal, and opening, starting, restarting and reloading one (Mail and Drive too).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import { appThemeCss } from "../../shared/theme";
import type { AppInfo, SettingsView } from "../../shared/types";
import type { MailTarget } from "../mail";
import type { SettingsAt } from "../Settings";
import { useActivity } from "../Activity";
import { post } from "../api";
import { setAppView } from "../appViews";
import { applyTheme } from "./theme";
import type { View } from "./types";

export function useAppFrames({
  settings,
  apps,
  setView,
  openSettings,
  refreshApps,
  waitingForApps,
  setMailTarget,
  setMailOpened,
  openAppRef,
}: {
  settings: SettingsView | null;
  apps: AppInfo[];
  setView: Dispatch<SetStateAction<View>>;
  openSettings: (at?: SettingsAt) => void;
  refreshApps: () => Promise<unknown>;
  waitingForApps: MutableRefObject<number>;
  setMailTarget: Dispatch<SetStateAction<MailTarget | null>>;
  setMailOpened: (on: boolean) => void;
  openAppRef: MutableRefObject<(id: string, target?: unknown) => void>;
}) {
  const { t } = useTranslation("common");
  // Apps opened so far stay loaded behind the other views; `go` is what an app's page starts with (a trip to open, a
  // route to import), and a new `key` loads it afresh.
  const [frames, setFrames] = useState<Record<string, { key: number; go: string }>>({});
  const framesNow = useRef(frames);
  framesNow.current = frames;
  const frameRefs = useRef<Record<string, HTMLIFrameElement | null>>({});
  // An app's page says when it's up (and so knows it is inside the portal): by app, the `key` of the page that said
  // so. One that loaded but never says it is a version from before it could be embedded.
  const [ready, setReady] = useState<Record<string, number>>({});
  const [silent, setSilent] = useState<Record<string, number>>({});
  // Drive (src/drive/), the same: loaded when first opened, then kept.
  const [driveOpened, setDriveOpened] = useState(false);
  const theme = settings?.theme;
  const sendTheme = useCallback(
    (frame: HTMLIFrameElement | null | undefined) => {
      if (theme && frame?.contentWindow)
        frame.contentWindow.postMessage({ type: "portal-theme", css: appThemeCss(theme), scheme: theme.scheme }, "*");
    },
    [theme],
  );
  // The theme reaches the page at once, and every embedded app as it changes.
  useEffect(() => {
    if (theme) {
      applyTheme(theme);
      Object.values(frameRefs.current).forEach(sendTheme);
    }
  }, [theme, sendTheme]);
  // What an app's page tells the portal: that it's up (it's sent the theme then, in case it changed since the page was
  // served), or that its own model settings were asked for, which are the portal's.
  const activity = useActivity(),
    { fromPage, pageGone } = activity;
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const app = String(e.data?.app || ""),
        frame = frameRefs.current[app];
      if (!frame || e.source !== frame.contentWindow) return;
      // What it's busy with, for the ring in the sidebar and the island (Activity.tsx).
      if (e.data?.type === "portal-activity") fromPage(app, e.data);
      // What it shows now (docs/apps.md, "What is on screen"), for the chats' turns and its tools.
      if (e.data?.type === "portal-view") setAppView(app, e.data.view);
      if (e.data?.type === "portal-app-ready") {
        setAppView(app, null);
        pageGone(app);
        setReady((r) => ({ ...r, [app]: framesNow.current[app]?.key ?? 0 }));
        sendTheme(frame);
      }
      if (e.data?.type === "portal-open-settings") openSettings();
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [sendTheme, fromPage, pageGone, openSettings]);

  /** Shows an app's page; with `target`, on whatever the app handed over to be shown (an "open" button on a card, a
   *  tool's `open`). A page that's already up is just told; one that isn't is loaded with it in its address. */
  const openApp = (id: string, target?: unknown) => {
    // Skills have no page: a card's "Open Skills settings" shows the settings there.
    if (id === "skills") return openSettings({ place: "skills" });
    // Mail is part of the portal: its page is a view of its own, loaded when first opened.
    if (id === "mail") {
      // (An email to show, or a draft to open for writing: what a mail card's button carries.)
      const t = target as Omit<MailTarget, "n"> | undefined;
      if (
        t &&
        typeof t === "object" &&
        ((typeof t.account === "string" && typeof t.id === "string") || (t.compose && typeof t.compose === "object"))
      )
        setMailTarget((was) => ({ ...t, n: (was?.n || 0) + 1 }));
      setMailOpened(true);
      return setView({ kind: "mail" });
    }
    if (id === "drive") {
      setDriveOpened(true);
      return setView({ kind: "drive" });
    }
    const frame = frameRefs.current[id],
      now = frames[id],
      app = apps.find((a) => a.id === id);
    // One that isn't running and that the portal knows how to start is started, and shown as soon as it answers.
    if (app && !app.running && !restarting && settings?.apps.some((e) => e.url === app.url && e.start)) {
      setView({ kind: "app", id });
      return void startShown(app);
    }
    if (target !== undefined && now && ready[id] === now.key && frame?.contentWindow)
      frame.contentWindow.postMessage({ type: "portal-open", target }, "*");
    else if (target !== undefined || !now)
      setFrames((f) => ({
        ...f,
        [id]: {
          key: (f[id]?.key || 0) + 1,
          go: target === undefined ? "" : `#portal-open=${encodeURIComponent(JSON.stringify(target))}`,
        },
      }));
    setView({ kind: "app", id });
  };
  openAppRef.current = openApp;
  /** Start from the bar above an app's page: an app that isn't running is started the way Settings → Apps says. */
  const startShown = async (a: AppInfo) => {
    setRestarting(a.id);
    setRestartNote("");
    waitingForApps.current = Date.now() + 30_000;
    try {
      await post("/api/apps/start", { url: a.url });
      await refreshApps();
      reload(a.id);
    } catch (e) {
      setRestartNote((e as Error).message.split("\n")[0]);
    }
    setRestarting("");
    setTimeout(() => setRestartNote(""), 8000);
  };
  const reload = (id: string) => {
    pageGone(id);
    refreshApps();
    setFrames((f) => ({ ...f, [id]: { key: (f[id]?.key || 0) + 1, go: "" } }));
  };
  /** Restart from the bar above an app's page: the app is asked to restart itself, and its page is loaded afresh. */
  const [restarting, setRestarting] = useState("");
  const [restartNote, setRestartNote] = useState("");
  const restartApp = async (a: AppInfo) => {
    setRestarting(a.id);
    setRestartNote("");
    try {
      const r = await post<{ rebuilt: boolean }>("/api/apps/restart", { url: a.url });
      setRestartNote(r.rebuilt ? t("app.rebuiltRestarted") : t("app.restarted"));
      reload(a.id);
    } catch (e) {
      setRestartNote((e as Error).message);
    }
    setRestarting("");
    setTimeout(() => setRestartNote(""), 8000);
  };
  /** An app's data changed (a chat's tool did something in it): its page is told to read it again. */
  const appChanged = (id: string) => frameRefs.current[id]?.contentWindow?.postMessage({ type: "portal-refresh" }, "*");
  return {
    frames,
    frameRefs,
    ready,
    silent,
    setSilent,
    driveOpened,
    sendTheme,
    activity,
    openApp,
    startShown,
    reload,
    restarting,
    restartNote,
    restartApp,
    appChanged,
  };
}
