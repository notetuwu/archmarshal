// The settings the frame holds (with the theme), the Settings window over whatever is shown, and the model that
// answers.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Theme } from "../../shared/theme";
import type { ModelList, SettingsView } from "../../shared/types";
import type { SettingsAt } from "../Settings";
import { api, put } from "../api";
import { thinkingIs } from "../Thinking";
import { onServerSettings } from "../ownSettings";
import { useUpdates } from "../updates";

export function useSettings(refreshModels: () => void) {
  const [settings, setSettings] = useState<SettingsView | null>(null);
  // Settings are a window over whatever is shown: where it is open (null: closed).
  const [settingsAt, setSettingsAt] = useState<SettingsAt | null>(null);
  const openSettings = useCallback((at: SettingsAt = { place: "local" }) => setSettingsAt(at), []);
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
      }),
    [refreshModels],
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

export function useActiveModel(models: ModelList, settings: SettingsView | null) {
  const [model, setModelState] = useState(() => localStorage.getItem("portal-model") || "");
  // The model that answers: the one picked last, else the default from Settings, else the first that can use tools.
  const activeModel = useMemo(() => {
    const ids = models.models.map((m) => m.id);
    if (ids.includes(model)) return model;
    if (settings && ids.includes(settings.ai.defaultModel)) return settings.ai.defaultModel;
    return models.models.find((m) => m.tools)?.id || ids[0] || "";
  }, [model, models, settings]);
  const setModel = (id: string) => {
    setModelState(id);
    localStorage.setItem("portal-model", id);
  };
  return { activeModel, setModel };
}
