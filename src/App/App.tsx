// The frame around everything: the left bar, and next to it the page (FramePage.tsx), the terminal drawer and what
// opens over them. What every view shares is held by useFrame.ts.
import { Suspense } from "react";
import { CommandPalette } from "../CommandPalette";
import { PictureViewer } from "../PictureView";
import { Pair } from "../phone/Pair";
import { Projects } from "../projects/runs";
import { TermDrawer } from "../term/Drawer";
import { SavedDialog } from "../term/Saved";
import { Games } from "./views";
import { useFrame } from "./useFrame";
import { FramePage } from "./FramePage";
import { FrameSidebar } from "./FrameSidebar";
import { PhoneFrame } from "./PhoneFrame";
import { Wall } from "./Wall";

export function App() {
  const f = useFrame();
  const { settings, terms } = f;
  if (f.locked) return <Pair />;
  if (!settings) return null;
  // A phone: its own page (phone/Phone.tsx), with the same chat.
  if (f.phone) return <PhoneFrame f={f} settings={settings} />;
  f.startable.current = settings.apps.filter((e) => e.enabled && e.start?.command).map((e) => e.url);
  return (
    <Projects.Provider value={f.projects.pj}>
      <Wall theme={settings.theme} />
      <div className={`shell${f.layout.folded ? " narrow" : ""}`}>
        <FrameSidebar f={f} settings={settings} />
        {f.games && (
          <Suspense fallback={null}>
            <Games onClose={() => f.setGames(false)} />
          </Suspense>
        )}
        <FramePage f={f} settings={settings} />
        <TermDrawer
          open={terms.termOpen}
          onClose={terms.foldTerm}
          folder={terms.termFolder}
          focus={terms.termFocus}
          secrets={terms.termSecrets}
          sessions={terms.termSessions}
          onSave={(tab) => terms.setSavedDlg({ entry: terms.termSaved.find((e) => e.id === tab.savedId), tab })}
        />
        {terms.savedDlg && (
          <SavedDialog
            entry={terms.savedDlg.entry}
            tab={terms.savedDlg.tab}
            hasSecret={!!terms.savedDlg.entry && terms.termSecrets.includes(terms.savedDlg.entry.id)}
            onSaved={terms.setTermSaved}
            onSecrets={terms.setTermSecrets}
            onClose={() => terms.setSavedDlg(null)}
          />
        )}
        <PictureViewer />
        <CommandPalette />
      </div>
    </Projects.Provider>
  );
}
