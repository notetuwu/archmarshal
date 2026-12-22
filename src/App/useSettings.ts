// The settings the frame holds (with the theme), the Settings window over whatever is shown, and the model that
// answers.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Theme } from "../../shared/theme";
import type { ModelList, SettingsView, SideSettings } from "../../shared/types";
import type { SettingsAt } from "../Settings";
import { api, put } from "../api";
import { thinkingIs } from "../Thinking";
import { onServerSettings } from "../ownSettings";
import { useUpdates } from "../updates";
import { aiOn } from "../side";

/** (The page can be newer than the server it talks to, until Archmarshal is started again after an update.) */
const ALL_ON: SideSettings = { ai: true, hide: [], asked: true, icons: {} };

export function useSettings(refreshModels: () => void, refreshApps: () => void) {
  const [held, setSettings] = useState<SettingsView | null>(null);
  const settings = useMemo(() => held && { ...held, side: held.side || ALL_ON }, [held]);
  // Settings are a window over whatever is shown: where it is open (null: closed).
  const [settingsAt, setSettingsAt] = useState<SettingsAt | null>(null);
  const openSettings = useCallback((at: SettingsAt = { place: aiOn() ? "local" : "parts" }) => setSettingsAt(at), []);
  // The first start after an update: Settings opens at Updates once, with what's new marked (the trip planner's way).
  const updatedFrom = useUpdates().state?.updatedFrom;
  useEffect(() => {
    if (updatedFrom !== undefined) openSettings({ place: "updates" });
  }, [updatedFrom, openSettings]);
  // A chat changed a setting kept on the server, as the person allowed (src/ownSettings.ts): read again, the look too.
  useEffect(() => {
    if (settings) thinkingIs(settings, (s) => setSettings((was) => (was ? { ...s, theme: was.theme } : s)));
  }, [settings]);
  useEffect(
    () =>
      onServerSettings(() => {
        api<SettingsView>("/api/settings")
          .then(setSettings)
          .catch(() => {});
        refreshModels();
        refreshApps();
      }),
    [refreshModels, refreshApps],
  );

  // Theme changes show at once and are saved a moment later (dragging a colour sends many).
  const saveTimer = useRef(0);
  const setTheme = (next: Theme) => {
    setSettings((s) => (s ? { ...s, theme: next } : s));
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      put("/api/settings", { theme: next }).catch(() => {});
    }, 400);
  };
  return { settings, setSettings, settingsAt, setSettingsAt, openSettings, setTheme };
}

/** The model that answers. A new chat starts with the default from Settings, whatever was picked elsewhere before;
 *  without a default, and in a chat opened again, it's the one picked last, else the first that can use tools. A pick
 *  holds for the chat it was made in (`key` tells the chat views apart, `id` is null in a new chat). */
export function useActiveModel(models: ModelList, settings: SettingsView | null, key: number, id: string | null) {
  const [last, setLast] = useState(() => localStorage.getItem("portal-model") || "");
  const [picked, setPicked] = useState<Record<number, string>>({});
  // (A new chat stays one that started new once it has its id.)
  const began = useRef(new Map<number, boolean>());
  if (!began.current.has(key)) began.current.set(key, id === null);
  const asNew = began.current.get(key);
  const { activeModel, startModel } = useMemo(() => {
    const ids = models.models.map((m) => m.id),
      first = models.models.find((m) => m.tools)?.id || ids[0] || "",
      of = (...wanted: (string | undefined)[]) => wanted.find((m) => m && ids.includes(m)) || first,
      def = settings?.ai.defaultModel;
    return {
      activeModel: of(picked[key], asNew ? def : last, asNew ? last : def),
      startModel: of(def, last),
    };
  }, [last, picked, key, asNew, models, settings]);
  const setModel = (m: string) => {
    setPicked((p) => ({ ...p, [key]: m }));
    setLast(m);
    localStorage.setItem("portal-model", m);
  };
  return { activeModel, startModel, setModel };
}
