// The Settings window over whatever is shown (loaded when first opened).
import { Suspense } from "react";
import type { SettingsView } from "../../shared/types";
import { Settings } from "./views";
import type { Frame } from "./useFrame";

export function SettingsDialog({ f, settings }: { f: Frame; settings: SettingsView }) {
  if (!f.settingsAt) return null;
  return (
    <Suspense fallback={null}>
      <Settings
        at={f.settingsAt}
        settings={settings}
        models={f.models}
        apps={f.apps}
        onModels={f.refreshModels}
        onTheme={f.setTheme}
        onClose={() => f.setSettingsAt(null)}
        onRestarted={(id) => {
          f.refreshApps();
          if (f.frames.frames[id]) f.frames.reload(id);
        }}
        onSaved={(s) => {
          f.setSettings((was) => (was ? { ...s, theme: was.theme } : s));
          f.refreshModels();
          f.refreshApps();
        }}
      />
    </Suspense>
  );
}
